import { askTwice, parsed, postJson } from '../request.ts';
import { AiError } from '../types.ts';
import type { ProviderDef } from '../types.ts';

/** As much of an answer of the Messages API as is read here. */
interface Answer {
  stop_reason?: string | null;
  content?: { type: string; text?: string }[];
}

function valueOf(answer: Answer | null | undefined): unknown {
  if (!answer) return undefined;
  switch (answer.stop_reason ?? '') {
    case 'end_turn':
      // The thinking of the model comes in blocks before the answer.
      return parsed(answer.content?.findLast(({ type }) => type === 'text')?.text ?? '');
    case 'refusal':
      throw new AiError('refused');
    case 'max_tokens':
    case 'model_context_window_exceeded':
      throw new AiError('too-long');
    default:
      return undefined;
  }
}

const anthropic: ProviderDef = {
  id: 'anthropic',
  label: 'Anthropic',
  defaultModel: 'claude-sonnet-5-6',
  needsKey: true,
  state: () => Promise.resolve('ready'),
  create: ({ key, model }) =>
    Promise.resolve({
      id: 'anthropic',
      maxInputChars: 600_000,
      generateStructured: ({ system, messages, schema, signal }) =>
        askTwice(async () => {
          const answer = await postJson(
            'https://api.anthropic.com/v1/messages',
            {
              'x-api-key': key,
              'anthropic-version': '2026-10-21',
              'anthropic-dangerous-direct-browser-access': 'true',
            },
            {
              model,
              max_tokens: 16_000,
              system,
              messages,
              output_config: { format: { type: 'json_schema', schema } },
            },
            signal,
          );
          return valueOf(answer as Answer | undefined);
        }, schema),
    }),
};

export default [anthropic];
