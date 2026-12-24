import type { Clock } from '../app.ts';

export interface GoogleRequest {
  method?: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE';
  url: string;
  query?: Record<string, string | number | boolean | undefined>;
  headers?: Record<string, string>;
  json?: unknown;
  body?: BodyInit;
  signal?: AbortSignal;
  timeoutMs?: number;
  /** Used as it is: a 401 on it is neither replayed nor reported to invalidate. */
  token?: string;
}

export interface Http {
  json<T>(r: GoogleRequest): Promise<T>;
  blob(r: GoogleRequest): Promise<Blob>;
  send(r: GoogleRequest): Promise<Response>;
  /** Google's clock minus this device's, in ms. */
  serverOffset(): number;
}

export type GoogleErrorKind =
  | 'unauthorized'
  | 'scope'
  | 'no-access'
  | 'rate'
  | 'quota'
  | 'policy'
  | 'conflict'
  | 'invalid'
  | 'offline'
  | 'server';

export class GoogleError extends Error {
  override name = 'GoogleError';
  kind: GoogleErrorKind;
  status: number;
  reason: string;

  constructor(kind: GoogleErrorKind, status: number, reason: string) {
    super(`${kind} (${status}): ${reason}`);
    this.kind = kind;
    this.status = status;
    this.reason = reason;
  }
}

export type Fetch = typeof fetch;

export interface HttpDeps {
  fetch: Fetch;
  clock: Clock;
  token(signal?: AbortSignal): Promise<string>;
  invalidate(token: string): void;
}

export function createHttp(d: HttpDeps): Http {
  throw new Error('not implemented');
}
