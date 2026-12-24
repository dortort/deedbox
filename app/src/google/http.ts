import type { Clock } from '../app.ts';
import { createLimit } from '../core/limit.ts';

export interface GoogleRequest {
  method?: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE';
  url: string;
  query?: Record<string, string | number | boolean | undefined>;
  headers?: Record<string, string>;
  json?: unknown;
  body?: BodyInit;
  signal?: AbortSignal;
  /** For the response to start; json() counts the body too. */
  timeoutMs?: number;
  /**
   * Given up at this time of the clock, whatever it is waiting for. A write is sent only once then,
   * because by the next try its content may be out of date.
   */
  deadline?: number;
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

/** Also the reason of everything that a sign-out ends. */
export function signedOut(): GoogleError {
  return new GoogleError('unauthorized', 401, 'signed-out');
}

export type Fetch = typeof fetch;

export interface HttpDeps {
  fetch: Fetch;
  clock: Clock;
  token(signal?: AbortSignal): Promise<string>;
  invalidate(token: string): void;
  /** Aborted at the sign-out. What was asked for one person must not go out with a token of the next. */
  session(): AbortSignal;
}

export const MAX_TRIES = 6;

const REASONS: Record<string, GoogleErrorKind> = {
  rateLimitExceeded: 'rate',
  userRateLimitExceeded: 'rate',
  dailyLimitExceeded: 'rate',
  sharingRateLimitExceeded: 'rate',
  storageQuotaExceeded: 'quota',
  teamDriveFileLimitExceeded: 'quota',
  insufficientPermissions: 'scope',
  ACCESS_TOKEN_SCOPE_INSUFFICIENT: 'scope',
  appNotAuthorizedToFile: 'no-access',
  insufficientFilePermissions: 'no-access',
};

function kindOf(status: number, reason: string): GoogleErrorKind {
  if (status === 401) return 'unauthorized';
  if (status === 403) return REASONS[reason] ?? 'policy';
  if (status === 404) return 'no-access';
  if (status === 409) return 'conflict';
  if (status === 429) return 'rate';
  return status >= 500 ? 'server' : 'invalid';
}

function reasonIn(body: string): string {
  try {
    const { error } = JSON.parse(body) as {
      error?: { errors?: { reason?: string }[]; status?: string };
    };
    return error?.errors?.[0]?.reason ?? error?.status ?? '';
  } catch {
    return '';
  }
}

export function toGoogleError(status: number, body: string): GoogleError {
  const reason = reasonIn(body);
  return new GoogleError(kindOf(status, reason), status, reason);
}

export function isRetryable(error: GoogleError): boolean {
  const { status, reason } = error;
  if (status === 429 || status >= 500) return true;
  return status === 403 && (reason === 'rateLimitExceeded' || reason === 'userRateLimitExceeded');
}

/** Full jitter. `tries` counts the attempts already made. */
export function backoff(clock: Clock, tries: number, signal?: AbortSignal): Promise<void> {
  return clock.sleep(clock.random() * Math.min(32_000, 1000 * 2 ** (tries - 1)), signal);
}

function address(r: GoogleRequest): string {
  const url = new URL(r.url);
  for (const [name, value] of Object.entries(r.query ?? {})) {
    if (value !== undefined) url.searchParams.set(name, String(value));
  }
  return url.href;
}

function withSignal(r: GoogleRequest, signal: AbortSignal): GoogleRequest {
  return { ...r, signal: r.signal ? AbortSignal.any([r.signal, signal]) : signal };
}

function tooLate(): GoogleError {
  return new GoogleError('offline', 0, 'timeout');
}

export function createHttp(d: HttpDeps): Http {
  // Called bare: the browser's fetch refuses to run as a method of another object.
  const { fetch: send } = d;
  const limit = createLimit(6);
  let offset = 0;

  /**
   * The Date header has whole seconds, so it only bounds the offset. The estimate moves no further
   * than the bounds require, and two clocks that agree stay at zero.
   */
  function noteDate(header: string | null, sentAt: number): void {
    const date = Date.parse(header ?? '');
    if (Number.isNaN(date)) return;
    const lowest = date - d.clock.now();
    const highest = date + 999 - sentAt;
    offset = Math.min(Math.max(offset, lowest), highest);
  }

  async function attempt<T>(
    r: GoogleRequest,
    token: string,
    read: (response: Response, started: () => void) => Promise<T>,
  ): Promise<T> {
    const timeout = new AbortController();
    const timer = setTimeout(() => timeout.abort(), r.timeoutMs ?? 30_000);
    const body = r.json === undefined ? r.body : JSON.stringify(r.json);
    const sentAt = d.clock.now();
    try {
      // A device that was asleep gets here before its timers have run.
      if (r.deadline !== undefined && sentAt >= r.deadline) throw tooLate();
      const response = await send(address(r), {
        method: r.method ?? 'GET',
        headers: {
          ...(r.json !== undefined && { 'Content-Type': 'application/json' }),
          ...r.headers,
          Authorization: `Bearer ${token}`,
        },
        signal: r.signal ? AbortSignal.any([r.signal, timeout.signal]) : timeout.signal,
        ...(body !== undefined && { body }),
      });
      noteDate(response.headers.get('Date'), sentAt);
      if (!response.ok) throw toGoogleError(response.status, await response.text());
      return await read(response, () => clearTimeout(timer));
    } catch (error) {
      if (error instanceof GoogleError) throw error;
      r.signal?.throwIfAborted();
      if (timeout.signal.aborted) throw tooLate();
      if (error instanceof TypeError) throw new GoogleError('offline', 0, 'network');
      throw error;
    } finally {
      clearTimeout(timer);
    }
  }

  async function request<T>(
    asked: GoogleRequest,
    read: (response: Response, started: () => void) => Promise<T>,
  ): Promise<T> {
    // One with its own token does not depend on who is signed in.
    const r = asked.token === undefined ? withSignal(asked, d.session()) : asked;
    if (r.deadline === undefined) return tryAll(r, read);
    const late = new AbortController();
    const done = new AbortController();
    d.clock.sleep(r.deadline - d.clock.now(), done.signal).then(
      () => late.abort(tooLate()),
      () => {},
    );
    try {
      return await tryAll(withSignal(r, late.signal), read);
    } finally {
      done.abort();
    }
  }

  async function tryAll<T>(
    r: GoogleRequest,
    read: (response: Response, started: () => void) => Promise<T>,
  ): Promise<T> {
    const isOnce = r.deadline !== undefined && (r.method ?? 'GET') !== 'GET';
    let replayed = r.token !== undefined;
    for (let tries = 1; ; tries++) {
      // Outside the limit: requests waiting for a sign-in must not hold up one that has its own token.
      const token = r.token ?? (await d.token(r.signal));
      try {
        return await limit(() => attempt(r, token, read), r.signal);
      } catch (error) {
        r.signal?.throwIfAborted();
        if (!(error instanceof GoogleError)) throw error;
        if (error.kind === 'unauthorized' && !replayed) {
          replayed = true;
          d.invalidate(token);
          if (isOnce) throw error;
        } else if (isRetryable(error) && tries < MAX_TRIES && !isOnce) {
          await backoff(d.clock, tries, r.signal);
        } else {
          throw error;
        }
      }
    }
  }

  return {
    json: <T>(r: GoogleRequest) =>
      request(r, async (response) => {
        const text = await response.text();
        return (text ? JSON.parse(text) : undefined) as T;
      }),
    blob: (r) =>
      request(r, (response, started) => {
        started();
        return response.blob();
      }),
    send: (r) => request(r, async (response) => response),
    serverOffset: () => offset,
  };
}
