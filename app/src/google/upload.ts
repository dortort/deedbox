import type { Clock } from '../app.ts';
import { createLimit } from '../core/limit.ts';
import type { Auth } from './auth.ts';
import { createdBefore, createDrive, filesUrl, ITEM_FIELDS } from './drive.ts';
import type { DriveItem, NewItem } from './drive.ts';
import { backoff, GoogleError, isRetryable, MAX_TRIES, toGoogleError } from './http.ts';
import type { Fetch, Http } from './http.ts';

export interface PutRequest {
  method: 'POST' | 'PATCH' | 'PUT';
  url: string;
  headers: Record<string, string>;
  body: Blob;
  onProgress?: (sent: number) => void;
  signal?: AbortSignal;
}

export interface PutResponse {
  status: number;
  header(name: string): string | null;
  text: string;
}

/** Resolves for every HTTP status and rejects only when no response arrives. */
export type Put = (r: PutRequest) => Promise<PutResponse>;

export interface UploadDeps {
  http: Http;
  auth: Pick<Auth, 'token' | 'invalidate' | 'session'>;
  clock: Clock;
  put: Put;
}

export interface UploadOptions {
  onProgress?: (sent: number) => void;
  signal?: AbortSignal;
}

interface Target {
  method: 'POST' | 'PATCH';
  url: string;
  metadata: object;
}

const documents = createLimit(2);
const NOT_FINISHED = 308;

/** A resumable session outlives lost connections and expired tokens. It ends with the file or a 4xx. */
async function transfer(
  d: UploadDeps,
  { method, url, metadata }: Target,
  file: File,
  { onProgress, signal }: UploadOptions,
): Promise<DriveItem> {
  const type = file.type || 'application/octet-stream';
  const abort = signal && { signal };
  let session: string | null = null;
  let sent = 0;
  let tries = 0;
  let replayed = false;

  async function start(): Promise<string> {
    const response = await d.http.send({
      method,
      url,
      query: { uploadType: 'resumable', supportsAllDrives: true, fields: ITEM_FIELDS },
      headers: { 'X-Upload-Content-Type': type, 'X-Upload-Content-Length': String(file.size) },
      json: metadata,
      ...abort,
    });
    const location = response.headers.get('Location');
    if (!location) throw new GoogleError('server', response.status, 'no upload session');
    return location;
  }

  async function put(headers: Record<string, string>, body: Blob, from?: number) {
    const token = await d.auth.token(signal);
    const response = await d.put({
      method: 'PUT',
      url: session ?? '',
      headers: { ...headers, Authorization: `Bearer ${token}` },
      body,
      ...(from !== undefined && { onProgress: (bytes: number) => onProgress?.(from + bytes) }),
      ...abort,
    });
    return { response, token };
  }

  /** Null when no answer arrived. */
  async function step(ask: boolean): Promise<{ response: PutResponse; token: string } | null> {
    try {
      if (ask) return await put({ 'Content-Range': `bytes */${file.size}` }, new Blob());
      if (sent === 0) return await put({ 'Content-Type': type }, file, 0);
      const range = `bytes ${sent}-${file.size - 1}/${file.size}`;
      return await put({ 'Content-Range': range }, file.slice(sent), sent);
    } catch (error) {
      signal?.throwIfAborted();
      if (error instanceof GoogleError) throw error;
      return null;
    }
  }

  async function wait(failure: GoogleError): Promise<void> {
    if (++tries >= MAX_TRIES) throw failure;
    await backoff(d.clock, tries, signal);
  }

  let ask = false;
  for (;;) {
    if (session === null) {
      session = await start();
      sent = 0;
      ask = false;
    }
    const answer = await step(ask);
    if (!answer) {
      await wait(new GoogleError('offline', 0, 'network'));
      ask = true;
      continue;
    }
    const { response, token } = answer;
    const { status } = response;
    if (status === 200 || status === 201) return JSON.parse(response.text) as DriveItem;
    if (status === NOT_FINISHED) {
      const last = /-(\d+)$/.exec(response.header('Range') ?? '')?.[1];
      const next = last === undefined ? 0 : Number(last) + 1;
      if (next > sent) {
        tries = 0;
        replayed = false;
      } else if (!ask) await wait(new GoogleError('server', status, 'upload stopped'));
      // No Range means nothing arrived, or that the browser may not read it.
      if (next === 0) session = null;
      sent = next;
      ask = false;
      continue;
    }
    const error = toGoogleError(status, response.text);
    if (status === 401 && !replayed) {
      replayed = true;
      d.auth.invalidate(token);
      ask = true;
    } else if (isRetryable(error)) {
      await wait(error);
      ask = true;
    } else if (status === 404 || status === 410) {
      await wait(error);
      session = null;
    } else {
      throw error;
    }
  }
}

/** From the call on, because an upload may wait long for its turn. */
function forSession({ auth }: UploadDeps, o: UploadOptions) {
  const signal = auth.session();
  return { ...o, signal: o.signal ? AbortSignal.any([o.signal, signal]) : signal };
}

export function uploadFile(
  d: UploadDeps,
  m: NewItem,
  file: File,
  o: UploadOptions,
): Promise<DriveItem> {
  const metadata = {
    ...m,
    mimeType: m.mimeType ?? (file.type || 'application/octet-stream'),
    originalFilename: m.originalFilename ?? file.name,
  };
  const { signal, ...options } = forSession(d, o);
  const target: Target = { method: 'POST', url: filesUrl(), metadata };
  const create = () => transfer(d, target, file, { ...options, signal });
  const get = (id: string) => createDrive(d.http).get(id);
  return documents(() => createdBefore(m.id, create, get), signal);
}

export function replaceFile(
  d: UploadDeps,
  id: string,
  file: File,
  o: UploadOptions,
): Promise<DriveItem> {
  const metadata = {
    mimeType: file.type || 'application/octet-stream',
    originalFilename: file.name,
  };
  const options = forSession(d, o);
  const target: Target = { method: 'PATCH', url: filesUrl(id), metadata };
  return documents(() => transfer(d, target, file, options), options.signal);
}

export const xhrPut: Put = ({ method, url, headers, body, onProgress, signal }) =>
  new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(signal.reason);
    const xhr = new XMLHttpRequest();
    xhr.open(method, url);
    for (const [name, value] of Object.entries(headers)) xhr.setRequestHeader(name, value);
    const abort = () => xhr.abort();
    signal?.addEventListener('abort', abort);
    xhr.upload.addEventListener('progress', ({ loaded }) => onProgress?.(loaded));
    xhr.addEventListener('load', () =>
      resolve({
        status: xhr.status,
        header: (name) => xhr.getResponseHeader(name),
        text: xhr.responseText,
      }),
    );
    xhr.addEventListener('error', () => reject(new TypeError('network')));
    xhr.addEventListener('abort', () => reject(signal?.reason));
    xhr.addEventListener('loadend', () => signal?.removeEventListener('abort', abort));
    xhr.send(body);
  });

export function fetchPut(send: Fetch): Put {
  return async ({ method, url, headers, body, onProgress, signal }) => {
    const response = await send(url, { method, headers, body, ...(signal && { signal }) });
    onProgress?.(body.size);
    return {
      status: response.status,
      header: (name) => response.headers.get(name),
      text: await response.text(),
    };
  };
}
