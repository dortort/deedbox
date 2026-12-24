import { AiError, checkShape } from './types.ts';
import type { AiErrorKind, JsonSchema } from './types.ts';

/** What a service answers when a request fails, as far as it says anything. */
interface Failure {
  error?: { type?: unknown; code?: unknown; message?: unknown };
}

const TOO_LONG = /too long|too large|context.{0,3}(?:length|window)|maximum context/i;

function kindOf(status: number, { type, code, message }: NonNullable<Failure['error']>) {
  const said = [type, code, message].filter((part) => typeof part === 'string').join(' ');
  if (status === 401 && /\bCORS\b/.test(said)) return 'browser-blocked';
  if (status === 413 || (status === 400 && TOO_LONG.test(said))) return 'too-long';
  if (said.includes('insufficient_quota')) return 'key';
  // An unknown model is answered with 404, and an account without credit with 402.
  if ([401, 402, 403, 404].includes(status)) return 'key';
  if (status === 408 || status === 429 || status >= 500) return 'rate';
  return 'bad-output';
}

/** The words of the service stay out of it, because some repeat a part of the key. */
export function failure(status: number, body: unknown): AiError {
  const kind: AiErrorKind = kindOf(status, (body as Failure | null)?.error ?? {});
  return new AiError(kind, `${kind} (${status})`);
}

export async function postJson(
  url: string,
  headers: Record<string, string>,
  body: unknown,
  signal: AbortSignal,
): Promise<unknown> {
  let response: Response;
  let answer: unknown;
  try {
    response = await fetch(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...headers },
      body: JSON.stringify(body),
      signal,
      credentials: 'omit',
      cache: 'no-store',
      referrerPolicy: 'no-referrer',
    });
    answer = parsed(await response.text());
  } catch {
    signal.throwIfAborted();
    throw new AiError('offline');
  }
  if (!response.ok) throw failure(response.status, answer);
  return answer;
}

/** Undefined for what is no JSON, which no schema accepts. */
export function parsed(text: string): unknown {
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return undefined;
  }
}

/** Models miss the schema now and then, and a second try mostly helps. */
export async function askTwice(ask: () => Promise<unknown>, schema: JsonSchema): Promise<unknown> {
  for (let i = 0; i < 2; i += 1) {
    const value = await ask();
    if (checkShape(schema, value)) return value;
  }
  throw new AiError('bad-output');
}
