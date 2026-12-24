import { afterEach, describe, expect, it, vi } from 'vitest';
import { deferred, settle, testClock } from '../core/testing.ts';
import { GoogleError } from './http.ts';
import type { GoogleRequest, Http } from './http.ts';
import { fetchPut, replaceFile, uploadFile, xhrPut } from './upload.ts';
import type { PutRequest, PutResponse, UploadDeps } from './upload.ts';

const FILE = new File(['0123456789'], 'scan.pdf', { type: 'application/pdf' });
const META = { id: 'x', name: 'Passport.pdf', parents: ['p'] };

type Answer = PutResponse | Error;

const done: Answer = { status: 200, header: () => null, text: '{"id":"x"}' };
const status = (code: number, range?: string): Answer => ({
  status: code,
  header: (name) => (name === 'Range' ? (range ?? null) : null),
  text: '',
});

function setup(answers: Answer[], sessions: (string | null | Error)[] = []) {
  const starts: GoogleRequest[] = [];
  const puts: PutRequest[] = [];
  const sleeps: number[] = [];
  let token = 1;
  const http = {
    async send(r: GoogleRequest) {
      starts.push(r);
      const session = sessions.length ? sessions.shift() : `https://upload/${starts.length}`;
      if (session instanceof Error) throw session;
      return new Response(null, { headers: session ? { Location: session } : {} });
    },
    json: async () => ({ id: 'x', existing: true }),
  };
  const deps: UploadDeps = {
    http: http as unknown as Http,
    auth: {
      token: async () => `t${token}`,
      invalidate: () => (token += 1),
      session: () => new AbortController().signal,
    },
    clock: { ...testClock(), sleep: async (ms) => void sleeps.push(ms) },
    async put(r) {
      puts.push(r);
      const answer = answers.shift() ?? done;
      if (answer instanceof Error) throw answer;
      return answer;
    },
  };
  return { deps, starts, puts, sleeps };
}

const lost = new TypeError('network');

describe('uploadFile', () => {
  it('starts a session and sends the file as one body', async () => {
    const { deps, starts, puts } = setup([]);
    expect(await uploadFile(deps, META, FILE, {})).toEqual({ id: 'x' });
    expect(starts[0]).toMatchObject({
      method: 'POST',
      query: { uploadType: 'resumable', supportsAllDrives: true },
      headers: { 'X-Upload-Content-Type': 'application/pdf', 'X-Upload-Content-Length': '10' },
      json: { ...META, mimeType: 'application/pdf', originalFilename: 'scan.pdf' },
    });
    expect(puts).toHaveLength(1);
    expect(puts[0]?.body).toBe(FILE);
    expect(puts[0]?.url).toBe('https://upload/1');
    expect(puts[0]?.headers).toEqual({
      'Content-Type': 'application/pdf',
      Authorization: 'Bearer t1',
    });
  });

  it('asks how far it got after a lost connection and sends the rest', async () => {
    const { deps, starts, puts } = setup([lost, status(308, 'bytes=0-3')]);
    const progress: number[] = [];
    await uploadFile(deps, META, FILE, { onProgress: (sent) => progress.push(sent) });
    expect(starts).toHaveLength(1);
    expect(puts.map((r) => r.headers['Content-Range'])).toEqual([
      undefined,
      'bytes */10',
      'bytes 4-9/10',
    ]);
    expect(await puts[2]?.body.text()).toBe('456789');
    puts[2]?.onProgress?.(2);
    expect(progress).toEqual([6]);
  });

  it('accepts that the whole file had arrived', async () => {
    const { deps, puts } = setup([lost, done]);
    expect(await uploadFile(deps, META, FILE, {})).toEqual({ id: 'x' });
    expect(puts[1]?.body.size).toBe(0);
  });

  it.each([
    ['nothing arrived or Range is unreadable', status(308)],
    ['the session is gone', status(404)],
  ])('starts again when %s', async (_name, answer) => {
    const { deps, starts, puts } = setup([lost, answer]);
    await uploadFile(deps, META, FILE, {});
    expect(starts).toHaveLength(2);
    expect(puts[2]).toMatchObject({ url: 'https://upload/2', body: FILE });
  });

  it('renews the token and goes on in the same session, more than once in a long upload', async () => {
    const { deps, starts, puts } = setup([
      status(401),
      status(308, 'bytes=0-1'),
      status(401),
      status(308, 'bytes=0-7'),
    ]);
    await uploadFile(deps, META, FILE, {});
    expect(starts).toHaveLength(1);
    expect(puts.map((r) => r.headers['Authorization'])).toEqual([
      'Bearer t1',
      'Bearer t2',
      'Bearer t2',
      'Bearer t3',
      'Bearer t3',
    ]);
  });

  it('gives up when nothing ever arrives, in whichever session', async () => {
    const { deps, starts, puts, sleeps } = setup(Array.from({ length: 50 }, () => status(308)));
    await expect(uploadFile(deps, META, FILE, {})).rejects.toMatchObject({ kind: 'server' });
    expect([starts.length, puts.length, sleeps.length]).toEqual([6, 6, 5]);
  });

  it('gives up after six failures without progress', async () => {
    const { deps, sleeps } = setup(Array.from({ length: 20 }, () => status(503)));
    await expect(uploadFile(deps, META, FILE, {})).rejects.toMatchObject({ kind: 'server' });
    expect(sleeps).toHaveLength(5);
    const offline = setup(Array.from({ length: 20 }, () => lost));
    await expect(uploadFile(offline.deps, META, FILE, {})).rejects.toMatchObject({
      kind: 'offline',
    });
  });

  it('stops at an error that a retry cannot help', async () => {
    const { deps, puts } = setup([status(400)]);
    await expect(uploadFile(deps, META, FILE, {})).rejects.toMatchObject({ kind: 'invalid' });
    expect(puts).toHaveLength(1);
    const blind = setup([], [null]);
    await expect(uploadFile(blind.deps, META, FILE, {})).rejects.toMatchObject({ kind: 'server' });
  });

  it.each([
    ['starting', [], [new GoogleError('conflict', 409, '')]],
    ['finishing', [status(409)], []],
  ])('returns the file an earlier try created, found when %s', async (_name, answers, sessions) => {
    const { deps } = setup(answers, sessions);
    expect(await uploadFile(deps, META, FILE, {})).toEqual({ id: 'x', existing: true });
  });

  it('stops when aborted', async () => {
    const abort = new AbortController();
    const { deps } = setup([]);
    const stopped: UploadDeps = {
      ...deps,
      async put() {
        abort.abort(new Error('stop'));
        throw lost;
      },
    };
    await expect(uploadFile(stopped, META, FILE, { signal: abort.signal })).rejects.toThrow('stop');
  });

  it('sends two documents at once and the third later', async () => {
    const gate = deferred();
    const { deps, starts } = setup([]);
    const slow: UploadDeps = { ...deps, put: (r) => gate.promise.then(() => deps.put(r)) };
    const uploads = [1, 2, 3].map(() => uploadFile(slow, META, FILE, {}));
    await settle();
    expect(starts).toHaveLength(2);
    gate.resolve();
    await Promise.all(uploads);
    expect(starts).toHaveLength(3);
  });

  it('gives a file without a type a neutral one', async () => {
    const { deps, starts, puts } = setup([]);
    await uploadFile(deps, META, new File(['x'], 'x'), {});
    expect(starts[0]?.json).toMatchObject({ mimeType: 'application/octet-stream' });
    expect(puts[0]?.headers['Content-Type']).toBe('application/octet-stream');
  });
});

it('replaceFile keeps the ID and the name', async () => {
  const { deps, starts } = setup([]);
  await replaceFile(deps, 'x', FILE, {});
  expect(starts[0]).toMatchObject({
    method: 'PATCH',
    url: 'https://www.googleapis.com/upload/drive/v3/files/x',
    json: { mimeType: 'application/pdf', originalFilename: 'scan.pdf' },
  });
  expect(starts[0]?.json).not.toHaveProperty('name');
});

it('fetchPut answers for every status and reports the size at the end', async () => {
  const sent: RequestInit[] = [];
  const put = fetchPut(async (_url, init) => {
    sent.push(init ?? {});
    return new Response('gone', { status: 404, headers: { Range: 'bytes=0-1' } });
  });
  const onProgress = vi.fn();
  const response = await put({
    method: 'PUT',
    url: 'https://u/',
    headers: {},
    body: FILE,
    onProgress,
  });
  expect(response).toMatchObject({ status: 404, text: 'gone' });
  expect(response.header('range')).toBe('bytes=0-1');
  expect(onProgress).toHaveBeenCalledExactlyOnceWith(10);
  expect(sent[0]?.body).toBe(FILE);
});

describe('xhrPut', () => {
  afterEach(() => vi.unstubAllGlobals());

  class FakeXhr extends EventTarget {
    static last: FakeXhr;
    upload = new EventTarget();
    status = 308;
    responseText = 'text';
    headers: Record<string, string> = {};
    body: unknown;
    constructor() {
      super();
      FakeXhr.last = this;
    }
    open() {}
    setRequestHeader(name: string, value: string) {
      this.headers[name] = value;
    }
    getResponseHeader(name: string) {
      return `${name}!`;
    }
    send(body: unknown) {
      this.body = body;
    }
    abort() {
      this.finish('abort');
    }
    finish(type: string) {
      this.dispatchEvent(new Event(type));
      this.dispatchEvent(new Event('loadend'));
    }
  }

  function start(signal?: AbortSignal) {
    vi.stubGlobal('XMLHttpRequest', FakeXhr);
    const onProgress = vi.fn();
    const headers = { A: 'b' };
    const request = { method: 'PUT', url: 'https://u/', headers, body: FILE, onProgress } as const;
    return { onProgress, response: xhrPut({ ...request, ...(signal && { signal }) }) };
  }

  it('sends the file itself, reports progress and resolves with any status', async () => {
    const { response, onProgress } = start();
    const xhr = FakeXhr.last;
    expect(xhr.body).toBe(FILE);
    expect(xhr.headers).toEqual({ A: 'b' });
    xhr.upload.dispatchEvent(Object.assign(new Event('progress'), { loaded: 4 }));
    expect(onProgress).toHaveBeenCalledWith(4);
    xhr.finish('load');
    const answer = await response;
    expect(answer).toMatchObject({ status: 308, text: 'text' });
    expect(answer.header('Range')).toBe('Range!');
  });

  it('rejects when no answer arrives or the caller stops it', async () => {
    const failed = start().response;
    FakeXhr.last.finish('error');
    await expect(failed).rejects.toThrow('network');

    const abort = new AbortController();
    const stopped = start(abort.signal).response;
    abort.abort(new Error('stop'));
    await expect(stopped).rejects.toThrow('stop');
    await expect(start(abort.signal).response).rejects.toThrow('stop');
  });
});
