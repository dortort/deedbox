import type { startFakeServer } from '@deedbox/fake-google/server.ts';

type FakeServer = Awaited<ReturnType<typeof startFakeServer>>;

export interface AiRequest {
  method: string;
  path: string;
  headers: Record<string, string>;
  body: Record<string, unknown>;
}

/** Any site may call it and read what it answers, like the services that Deedbox knows. */
function withCors(response: Response): Response {
  const headers = new Headers(response.headers);
  headers.set('access-control-allow-origin', '*');
  headers.set('access-control-allow-headers', '*, authorization');
  headers.set('access-control-allow-methods', 'POST');
  return new Response(response.body, { status: response.status, headers });
}

/**
 * Puts a reading service at a host for the rest of a test. The result fills with the requests it
 * gets, without the questions of the browser before them.
 */
export function routeAi(
  fake: FakeServer,
  host: string,
  answer: (request: AiRequest) => Response,
): AiRequest[] {
  const requests: AiRequest[] = [];
  fake.route(host, async (r) => {
    if (r.method === 'OPTIONS') return withCors(new Response(null, { status: 204 }));
    const request: AiRequest = {
      method: r.method,
      path: new URL(r.url).pathname,
      headers: Object.fromEntries(r.headers),
      body: (await r.json()) as AiRequest['body'],
    };
    requests.push(request);
    return withCors(answer(request));
  });
  return requests;
}

/** An answer of the Messages API. */
export const anthropicAnswer = (value: object, stop = 'end_turn') =>
  Response.json({
    type: 'message',
    role: 'assistant',
    content: [
      { type: 'thinking', thinking: '', signature: 'EqQB' },
      { type: 'text', text: JSON.stringify(value) },
    ],
    stop_reason: stop,
  });

export const anthropicError = (status: number, type: string, message: string) =>
  Response.json({ type: 'error', error: { type, message } }, { status });

/** An answer of the Chat Completions API. */
export const openAiAnswer = (value: object, reason = 'stop') =>
  Response.json({
    object: 'chat.completion',
    choices: [
      {
        index: 0,
        message: { role: 'assistant', content: JSON.stringify(value), refusal: null },
        finish_reason: reason,
      },
    ],
  });
