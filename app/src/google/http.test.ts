import { describe, expect, it, vi } from 'vitest';
import { deferred, settle, testClock } from '../core/testing.ts';
import { createHttp, GoogleError, signedOut } from './http.ts';
import type { Fetch, HttpDeps } from './http.ts';

const FILES = 'https://www.googleapis.com/drive/v3/files';

function refusal(status: number, reason?: string): Response {
  const error = { code: status, errors: reason ? [{ reason }] : undefined };
  return new Response(JSON.stringify({ error }), { status });
}

const dated = (ms: number) => new Response('1', { headers: { Date: new Date(ms).toUTCString() } });

const hang: Fetch = (_url, init) =>
  new Promise((_resolve, reject) => {
    init?.signal?.addEventListener('abort', () => reject(init.signal?.reason));
  });

function setup(answer: (n: number, r: Request) => Response | Promise<Response>) {
  const clock = testClock();
  const sleeps: number[] = [];
  // Backoff takes no time here, a deadline does.
  const sleep: HttpDeps['clock']['sleep'] = async (ms, signal) =>
    ms < 30_000 ? void sleeps.push(ms) : clock.sleep(ms, signal);
  const requests: Request[] = [];
  const fetch: Fetch = async (url, init) => {
    init?.signal?.throwIfAborted();
    const request = new Request(url, init);
    requests.push(request);
    return answer(requests.length, request);
  };
  let current = 'one';
  const token = vi.fn(async () => current);
  const invalidate = vi.fn((_token: string) => void (current = 'two'));
  const person = new AbortController();
  const session = () => person.signal;
  const http = createHttp({ fetch, clock: { ...clock, sleep }, token, invalidate, session });
  return { http, requests, sleeps, token, invalidate, clock, person };
}

it('sends the token, the query without undefined values and a JSON body', async () => {
  const { http, requests } = setup(() => Response.json({ id: 'x' }));
  const answer = await http.json({
    method: 'POST',
    url: FILES,
    query: { a: 1, b: undefined, c: true },
    headers: { 'X-Test': 'y' },
    json: { name: 'n' },
  });
  expect(answer).toEqual({ id: 'x' });
  const [request] = requests;
  expect(request?.url).toBe(`${FILES}?a=1&c=true`);
  expect(request?.headers.get('Authorization')).toBe('Bearer one');
  expect(request?.headers.get('Content-Type')).toBe('application/json');
  expect(request?.headers.get('X-Test')).toBe('y');
  expect(await request?.json()).toEqual({ name: 'n' });
});

it('reads blobs, raw responses and empty answers', async () => {
  const { http } = setup((n) =>
    n === 3 ? new Response(null, { status: 204 }) : new Response('b'),
  );
  expect(await (await http.blob({ url: FILES })).text()).toBe('b');
  expect((await http.send({ url: FILES })).status).toBe(200);
  expect(await http.json({ url: FILES })).toBeUndefined();
});

describe('retries', () => {
  it.each([
    [429, undefined, 'rate'],
    [500, undefined, 'server'],
    [503, undefined, 'server'],
    [403, 'rateLimitExceeded', 'rate'],
    [403, 'userRateLimitExceeded', 'rate'],
  ])('%i %s six times with full jitter, then reports %s', async (status, reason, kind) => {
    const { http, requests, sleeps } = setup(() => refusal(status, reason));
    await expect(http.json({ url: FILES })).rejects.toMatchObject({ kind, status });
    expect(requests).toHaveLength(6);
    expect(sleeps).toEqual([500, 1000, 2000, 4000, 8000]);
  });

  it.each([
    [400, 'badRequest', 'invalid'],
    [403, 'sharingRateLimitExceeded', 'rate'],
    [403, 'storageQuotaExceeded', 'quota'],
    [403, 'insufficientPermissions', 'scope'],
    [403, 'appNotAuthorizedToFile', 'no-access'],
    [403, 'cannotSetExpiration', 'policy'],
    [404, 'notFound', 'no-access'],
    [409, 'fileIdInUse', 'conflict'],
  ])('%i %s is %s at once', async (status, reason, kind) => {
    const { http, requests } = setup(() => refusal(status, reason));
    await expect(http.json({ url: FILES })).rejects.toMatchObject({ kind, status, reason });
    expect(requests).toHaveLength(1);
  });

  it('succeeds when a later try does', async () => {
    const { http } = setup((n) => (n < 3 ? refusal(503) : Response.json(n)));
    expect(await http.json({ url: FILES })).toBe(3);
  });

  it('copes with an error page that is not JSON', async () => {
    const { http } = setup(() => new Response('<html>', { status: 400 }));
    await expect(http.json({ url: FILES })).rejects.toMatchObject({ kind: 'invalid', reason: '' });
  });
});

describe('401', () => {
  it('invalidates, waits for a new token and replays once', async () => {
    const { http, requests, invalidate } = setup((n) =>
      n === 1 ? refusal(401) : Response.json(1),
    );
    expect(await http.json({ url: FILES, method: 'POST', json: { a: 1 } })).toBe(1);
    expect(invalidate).toHaveBeenCalledExactlyOnceWith('one');
    expect(requests[1]?.headers.get('Authorization')).toBe('Bearer two');
    expect(await requests[1]?.json()).toEqual({ a: 1 });
  });

  it('a second one is an error', async () => {
    const { http, requests } = setup(() => refusal(401));
    await expect(http.json({ url: FILES })).rejects.toMatchObject({ kind: 'unauthorized' });
    expect(requests).toHaveLength(2);
  });

  it('is final for a request that brought its own token', async () => {
    const { http, requests, token, invalidate } = setup(() => refusal(401));
    await expect(http.json({ url: FILES, token: 'mine' })).rejects.toBeInstanceOf(GoogleError);
    expect(requests).toHaveLength(1);
    expect(requests[0]?.headers.get('Authorization')).toBe('Bearer mine');
    expect(token).not.toHaveBeenCalled();
    expect(invalidate).not.toHaveBeenCalled();
  });

  it('replays every request of a queue', async () => {
    const { http, requests } = setup((_n, r) =>
      r.headers.get('Authorization') === 'Bearer one' ? refusal(401) : Response.json(1),
    );
    const all = Array.from({ length: 10 }, () => http.json({ url: FILES }));
    expect(await Promise.all(all)).toEqual(Array(10).fill(1));
    expect(requests.length).toBeLessThanOrEqual(20);
  });
});

it('runs at most six at once', async () => {
  const gate = deferred();
  const { http, requests } = setup(async () => {
    await gate.promise;
    return Response.json(1);
  });
  const all = Array.from({ length: 8 }, () => http.json({ url: FILES }));
  await settle();
  expect(requests).toHaveLength(6);
  gate.resolve();
  await Promise.all(all);
  expect(requests).toHaveLength(8);
});

it('tells a lost connection, a timeout and an abort apart', async () => {
  const lost = setup(() => Promise.reject(new TypeError('fetch failed')));
  await expect(lost.http.json({ url: FILES })).rejects.toMatchObject({
    kind: 'offline',
    reason: 'network',
  });
  expect(lost.requests).toHaveLength(1);

  const slow = createHttp({
    fetch: hang,
    clock: testClock(),
    token: async () => 't',
    invalidate: () => {},
    session: () => new AbortController().signal,
  });
  await expect(slow.json({ url: FILES, timeoutMs: 5 })).rejects.toMatchObject({
    kind: 'offline',
    reason: 'timeout',
  });
  const abort = new AbortController();
  const stopped = slow.json({ url: FILES, signal: abort.signal });
  await settle();
  abort.abort();
  await expect(stopped).rejects.toMatchObject({ name: 'AbortError' });
});

it('a sign-out ends what is under way, but not a request with a token of its own', async () => {
  const { http, invalidate, person } = setup(
    () =>
      new Promise((_, reject) =>
        person.signal.addEventListener('abort', () => reject(new Error('aborted'))),
      ),
  );
  const [asked, own] = [http.json({ url: FILES }), http.json({ url: FILES, token: 'mine' })];
  const results = Promise.allSettled([asked, own]);
  await settle();
  person.abort(signedOut());
  expect(await results).toMatchObject([
    { reason: { reason: 'signed-out' } },
    { reason: { message: 'aborted' } },
  ]);
  expect(invalidate).not.toHaveBeenCalled();
});

describe('a deadline', () => {
  const write = { method: 'PATCH', url: FILES, body: 'old' } as const;

  it.each([401, 429, 503])('a write answered %i is not sent again', async (status) => {
    const { http, requests, invalidate, clock } = setup(() => refusal(status));
    const inTime = { ...write, deadline: clock.now() + 30_000 };
    await expect(http.json(inTime)).rejects.toMatchObject({ status });
    expect(requests).toHaveLength(1);
    expect(invalidate).toHaveBeenCalledTimes(status === 401 ? 1 : 0);
  });

  it('a read is tried again until then', async () => {
    const { http, clock } = setup((n) => (n < 3 ? refusal(503) : Response.json(n)));
    expect(await http.json({ url: FILES, deadline: clock.now() + 30_000 })).toBe(3);
  });

  it('ends the wait for a sign-in, for a free place and for the answer', async () => {
    const clock = testClock();
    const sent = vi.fn(hang);
    let isSignedIn = false;
    const http = createHttp({
      fetch: sent,
      clock,
      token: (signal) =>
        isSignedIn
          ? Promise.resolve('t')
          : new Promise((_, reject) =>
              signal?.addEventListener('abort', () => reject(signal.reason)),
            ),
      invalidate: () => {},
      session: () => new AbortController().signal,
    });
    const late = { kind: 'offline', reason: 'timeout' };
    const send = () => http.json({ ...write, deadline: clock.now() + 30_000 }).catch((e) => e);
    const waiting = send();
    await clock.advance(30_000);
    expect(await waiting).toMatchObject(late);
    expect(sent).not.toHaveBeenCalled();
    isSignedIn = true;
    const queue = Array.from({ length: 7 }, send);
    await clock.advance(30_000);
    for (const error of await Promise.all(queue)) expect(error).toMatchObject(late);
    expect(sent).toHaveBeenCalledTimes(6);
  });

  it('sends nothing when the device slept through it', async () => {
    const clock = testClock();
    const fetch = vi.fn(hang);
    const http = createHttp({
      fetch,
      clock,
      token: async () => 't',
      invalidate: () => {},
      session: () => new AbortController().signal,
    });
    const deadline = clock.now() + 30_000;
    const sent = http.json({ ...write, deadline });
    vi.spyOn(clock, 'now').mockReturnValue(deadline);
    await expect(sent).rejects.toMatchObject({ kind: 'offline' });
    expect(fetch).not.toHaveBeenCalled();
  });
});

describe('serverOffset', () => {
  it('stays at zero while the clocks agree to the second', async () => {
    const { http, clock } = setup(() => dated(clock.now()));
    await clock.advance(700);
    await http.json({ url: FILES });
    expect(http.serverOffset()).toBe(0);
  });

  it.each([300_000, -300_000])(
    'follows a clock that is %i ms off to within a second',
    async (skew) => {
      const { http, clock } = setup(() => dated(clock.now() + skew));
      await http.json({ url: FILES });
      expect(Math.abs(http.serverOffset() - skew)).toBeLessThan(1000);
    },
  );

  it('ignores an answer without a date', async () => {
    const { http } = setup(() => Response.json(1));
    await http.json({ url: FILES });
    expect(http.serverOffset()).toBe(0);
  });
});
