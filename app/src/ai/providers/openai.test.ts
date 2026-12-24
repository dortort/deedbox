import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { AiError, JsonSchema } from '../types.ts';

vi.mock('../../config.ts', () => ({ config: { aiEndpoint: 'https://ai.home.example:8443/v1/' } }));
const { default: defs } = await import('./openai.ts');

const schema: JsonSchema = {
  type: 'object',
  properties: { title: { type: 'string' } },
  required: ['title'],
  additionalProperties: false,
};
const fetched = vi.fn<typeof fetch>();

beforeEach(() => vi.stubGlobal('fetch', fetched));
afterEach(() => {
  fetched.mockReset();
  vi.unstubAllGlobals();
});

/** As Chat Completions answers. */
const completion = (reason: string, content: string | null, refusal: string | null = null) => ({
  id: 'chatcmpl-B9MBs8CjcvOU2jLn4n570S5qMJKcT',
  object: 'chat.completion',
  created: 1_797_811_200,
  model: 'gpt-6.2-sol',
  choices: [
    {
      index: 0,
      message: { role: 'assistant', content, refusal },
      logprobs: null,
      finish_reason: reason,
    },
  ],
  usage: { prompt_tokens: 19, completion_tokens: 10, total_tokens: 29 },
});
const failed = (code: string | number | null, message: string, type = 'invalid_request_error') => ({
  error: { message, type, param: null, code },
});
const answers = (...bodies: [status: number, body: unknown][]) => {
  for (const [status, body] of bodies)
    fetched.mockResolvedValueOnce(Response.json(body, { status }));
};

async function ask(id: string, key = 'sk-secret') {
  const def = defs.find((found) => found.id === id);
  const provider = await def?.create({ key, model: 'some-model' });
  return provider?.generateStructured({
    system: 'Read it.',
    messages: [{ role: 'user', content: 'A lease' }],
    schema,
    signal: new AbortController().signal,
  });
}
const kindOf = () => ask('openai').catch((error: unknown) => (error as AiError).kind);
const sent = () => {
  const [url, init] = fetched.mock.lastCall ?? [];
  return { url, headers: init?.headers, body: JSON.parse(init?.body as string) as unknown };
};

const body = {
  model: 'some-model',
  messages: [
    { role: 'system', content: 'Read it.' },
    { role: 'user', content: 'A lease' },
  ],
  response_format: { type: 'json_schema', json_schema: { name: 'answer', strict: true, schema } },
};

it.each([
  ['openai', 'https://api.openai.com/v1/chat/completions', body],
  [
    'openrouter',
    'https://openrouter.ai/api/v1/chat/completions',
    { ...body, provider: { require_parameters: true } },
  ],
  ['custom', 'https://ai.home.example:8443/v1/chat/completions', body],
])('asks %s for the schema', async (id, url, expected) => {
  answers([200, completion('stop', '{"title":"Lease"}')]);
  await expect(ask(id)).resolves.toEqual({ title: 'Lease' });
  expect(sent()).toEqual({
    url,
    headers: { 'content-type': 'application/json', authorization: 'Bearer sk-secret' },
    body: expected,
  });
});

it('sends no key where there is none', async () => {
  answers([200, completion('stop', '{"title":"Lease"}')]);
  await ask('custom', '');
  expect(sent().headers).toEqual({ 'content-type': 'application/json' });
});

it('asks once more when the answer is not what was asked for', async () => {
  answers([200, completion('stop', '{}')], [200, completion('stop', '{"title":"Lease"}')]);
  await expect(ask('openai')).resolves.toEqual({ title: 'Lease' });
  answers([200, completion('tool_calls', null)], [200, { object: 'other' }]);
  await expect(kindOf()).resolves.toBe('bad-output');
});

it.each([
  ['a refusal', 200, completion('stop', null, 'I cannot help with that.'), 'refused'],
  ['a filter', 200, completion('content_filter', ''), 'refused'],
  ['a cut answer', 200, completion('length', '{"title":"Le'), 'too-long'],
  ['a wrong key', 401, failed('invalid_api_key', 'Incorrect API key provided: sk-se*ret'), 'key'],
  [
    'no credit',
    429,
    failed('insufficient_quota', 'You exceeded your quota', 'insufficient_quota'),
    'key',
  ],
  ['an unknown model', 404, failed('model_not_found', 'The model does not exist'), 'key'],
  ['too much text', 400, failed('context_length_exceeded', 'Reduce the length'), 'too-long'],
  ['too many requests', 429, failed('rate_limit_exceeded', 'Rate limit reached'), 'rate'],
  ['an outage', 503, 'upstream connect error', 'rate'],
  ['a failure behind the router', 200, { error: { code: 502, message: 'Provider error' } }, 'rate'],
  ['an unnamed failure behind the router', 200, { error: {} }, 'rate'],
])('does not repeat after %s', async (_, status, answer, kind) => {
  answers([status, answer]);
  await expect(kindOf()).resolves.toBe(kind);
  expect(fetched).toHaveBeenCalledTimes(1);
});

it('keeps what the service wrote about the key out of the error', async () => {
  answers([401, failed('invalid_api_key', 'Incorrect API key provided: sk-secret')]);
  const error = await ask('openai').catch((thrown: unknown) => thrown);
  expect(String(error)).not.toContain('sk-');
});

it('names the custom service by its address, and can use each at once', async () => {
  expect(defs.map(({ label }) => label)).toEqual(['OpenAI', 'OpenRouter', 'ai.home.example:8443']);
  for (const def of defs) await expect(def.state()).resolves.toBe('ready');
});
