import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { AiError, JsonSchema } from '../types.ts';
import defs from './anthropic.ts';

const schema: JsonSchema = {
  type: 'object',
  properties: { title: { type: ['string', 'null'] } },
  required: ['title'],
  additionalProperties: false,
};
const fetched = vi.fn<typeof fetch>();
const signal = new AbortController().signal;

beforeEach(() => vi.stubGlobal('fetch', fetched));
afterEach(() => {
  fetched.mockReset();
  vi.unstubAllGlobals();
});

/** As the Messages API answers, with the thinking first. */
const message = (stop: string, text?: string) => ({
  id: 'msg_01XFDUDYJgAACzvnptvVoYEL',
  type: 'message',
  role: 'assistant',
  model: 'claude-sonnet-5-6',
  content: [
    { type: 'thinking', thinking: '', signature: 'EqQBCgIYAhIM' },
    ...(text === undefined ? [] : [{ type: 'text', text }]),
  ],
  stop_reason: stop,
  stop_sequence: null,
  usage: { input_tokens: 2095, output_tokens: 503 },
});
const failed = (type: string, text: string) => ({
  type: 'error',
  error: { type, message: text },
  request_id: 'req_011CSHoEeqs5C35K2UUqR7Fy',
});
const answers = (...bodies: [status: number, body: unknown][]) => {
  for (const [status, body] of bodies)
    fetched.mockResolvedValueOnce(Response.json(body, { status }));
};

async function ask() {
  const provider = await defs[0]?.create({ key: 'sk-ant-secret', model: 'claude-sonnet-5-6' });
  return provider?.generateStructured({
    system: 'Read it.',
    messages: [{ role: 'user', content: 'A lease' }],
    schema,
    signal,
  });
}
const kindOf = () => ask().catch((error: unknown) => (error as AiError).kind);

it('asks for the schema and reads the last text', async () => {
  answers([200, message('end_turn', '{"title":"Lease"}')]);
  await expect(ask()).resolves.toEqual({ title: 'Lease' });
  const [url, init] = fetched.mock.calls[0] ?? [];
  expect(url).toBe('https://api.anthropic.com/v1/messages');
  expect(init).toMatchObject({
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'x-api-key': 'sk-ant-secret',
      'anthropic-version': '2026-10-21',
      'anthropic-dangerous-direct-browser-access': 'true',
    },
  });
  expect(JSON.parse(init?.body as string)).toEqual({
    model: 'claude-sonnet-5-6',
    max_tokens: 16_000,
    system: 'Read it.',
    messages: [{ role: 'user', content: 'A lease' }],
    output_config: { format: { type: 'json_schema', schema } },
  });
});

it.each([
  ['the schema was missed', message('schema_enforcement_failed', '{"title":')],
  ['the answer is no JSON', message('end_turn', 'Here it is')],
  ['the shape is another', message('end_turn', '{"name":"Lease"}')],
  ['there is no text', message('end_turn')],
  ['the turn did not end', message('pause_turn', '{"title":"Lease"}')],
])('asks once more when %s', async (_, first) => {
  answers([200, first], [200, message('end_turn', '{"title":null}')]);
  await expect(ask()).resolves.toEqual({ title: null });
  answers([200, first], [200, first]);
  await expect(kindOf()).resolves.toBe('bad-output');
  expect(fetched).toHaveBeenCalledTimes(4);
});

it.each([
  ['refusal', 'refused'],
  ['max_tokens', 'too-long'],
  ['model_context_window_exceeded', 'too-long'],
])('does not repeat after %s', async (stop, kind) => {
  answers([200, message(stop, '{"title":"Lease"}')]);
  await expect(kindOf()).resolves.toBe(kind);
  expect(fetched).toHaveBeenCalledTimes(1);
});

it.each([
  [401, 'authentication_error', 'invalid x-api-key', 'key'],
  [
    401,
    'authentication_error',
    'CORS requests are not allowed for this Organization because of its settings.',
    'browser-blocked',
  ],
  [402, 'billing_error', 'Your credit balance is too low', 'key'],
  [403, 'permission_error', 'Your API key does not have permission', 'key'],
  [404, 'not_found_error', 'model: claude-none', 'key'],
  [400, 'invalid_request_error', 'prompt is too long: 1200000 tokens > 1000000', 'too-long'],
  [400, 'invalid_request_error', 'output_config: Extra inputs are not permitted', 'bad-output'],
  [413, 'request_too_large', 'Request exceeds the maximum size', 'too-long'],
  [429, 'rate_limit_error', 'This request would exceed your rate limit', 'rate'],
  [529, 'overloaded_error', 'Overloaded', 'rate'],
])('reads %i %s (%s) as %s', async (status, type, text, kind) => {
  answers([status, failed(type, text)]);
  await expect(kindOf()).resolves.toBe(kind);
  expect(fetched).toHaveBeenCalledTimes(1);
});

it('says that there is no connection, and passes a cancellation on', async () => {
  fetched.mockRejectedValueOnce(new TypeError('Failed to fetch'));
  await expect(kindOf()).resolves.toBe('offline');

  const provider = await defs[0]?.create({ key: 'k', model: 'm' });
  const cancelled = AbortSignal.abort();
  fetched.mockRejectedValueOnce(cancelled.reason);
  await expect(
    provider?.generateStructured({ system: '', messages: [], schema, signal: cancelled }),
  ).rejects.toBe(cancelled.reason);
});

it('can be used at once', async () => {
  await expect(defs[0]?.state()).resolves.toBe('ready');
});
