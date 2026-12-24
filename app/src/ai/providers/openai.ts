import { config } from '../../config.ts';
import { askTwice, failure, parsed, postJson } from '../request.ts';
import { AiError } from '../types.ts';
import type { AiProvider, ProviderDef } from '../types.ts';

/** As much of an answer of the Chat Completions API as is read here. */
interface Answer {
  choices?: {
    finish_reason?: string | null;
    message?: { content?: string | null; refusal?: string | null };
  }[];
  /** OpenRouter says with a status of 200 that the company behind it failed. */
  error?: { code?: unknown };
}

function valueOf(answer: Answer | null | undefined): unknown {
  if (answer?.error) throw failure(Number(answer.error.code) || 500, answer);
  const { finish_reason: reason, message } = answer?.choices?.[0] ?? {};
  if (message?.refusal || reason === 'content_filter') throw new AiError('refused');
  if (reason === 'length') throw new AiError('too-long');
  return reason === 'stop' ? parsed(message?.content ?? '') : undefined;
}

interface Service {
  id: AiProvider['id'];
  label: string;
  base: string;
  defaultModel: string;
  needsKey: boolean;
  maxInputChars: number;
  extra?: Record<string, unknown>;
}

const provider = ({ base, maxInputChars, extra, ...def }: Service): ProviderDef => ({
  ...def,
  state: () => Promise.resolve('ready'),
  create: ({ key, model }) =>
    Promise.resolve({
      id: def.id,
      maxInputChars,
      generateStructured: ({ system, messages, schema, signal }) =>
        askTwice(async () => {
          const answer = await postJson(
            `${base}/chat/completions`,
            key ? { authorization: `Bearer ${key}` } : {},
            {
              model,
              messages: [{ role: 'system', content: system }, ...messages],
              response_format: {
                type: 'json_schema',
                json_schema: { name: 'answer', strict: true, schema },
              },
              ...extra,
            },
            signal,
          );
          return valueOf(answer as Answer | undefined);
        }, schema),
    }),
});

const defs = [
  provider({
    id: 'openai',
    label: 'OpenAI',
    base: 'https://api.openai.com/v1',
    defaultModel: 'gpt-6.2-sol',
    needsKey: true,
    maxInputChars: 600_000,
  }),
  provider({
    id: 'openrouter',
    label: 'OpenRouter',
    base: 'https://openrouter.ai/api/v1',
    defaultModel: 'anthropic/claude-sonnet-5.6',
    needsKey: true,
    maxInputChars: 600_000,
    // Without it, a company that cannot keep to a schema may get the request.
    extra: { provider: { require_parameters: true } },
  }),
];

if (config.aiEndpoint !== null) {
  defs.push(
    provider({
      id: 'custom',
      label: new URL(config.aiEndpoint).host,
      base: config.aiEndpoint.replace(/\/+$/, ''),
      defaultModel: '',
      needsKey: false,
      // Models that people run themselves take less.
      maxInputChars: 100_000,
    }),
  );
}

export default defs;
