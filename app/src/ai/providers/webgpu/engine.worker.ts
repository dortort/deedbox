import { MLCEngine } from '@mlc-ai/web-llm';
import { CONTEXT_TOKENS, MODEL_ID, MODEL_URL } from './model.ts';
import type { EngineAnswer, EngineMessage } from './model.ts';

declare const self: DedicatedWorkerGlobalScope;

// oxlint-disable-next-line unicorn/require-post-message-target-origin -- a worker has none
const send = (message: EngineAnswer) => self.postMessage(message);

let engine: MLCEngine | null = null;

async function load(library: string): Promise<string> {
  engine = new MLCEngine({
    appConfig: {
      model_list: [
        {
          model: MODEL_URL,
          model_id: MODEL_ID,
          model_lib: library,
          required_features: ['shader-f16'],
          overrides: {
            context_window_size: CONTEXT_TOKENS,
            max_history_size: 1,
            conv_config: { stop_token_ids: [248046, 248044] },
          },
          // The weights have no hash of their own. Their address holds the revision.
          integrity: {
            config: 'sha256-Q1d7bemkxizw/pxe5XvFLrsvxIfGSiG/eNYkMRhrSwE=',
            tokenizer: {
              'tokenizer.json': 'sha256-X55NSQGpK5l+RjwfRgVQiLbMpcphplItG59kxLuBy0I=',
            },
          },
        },
      ],
    },
    initProgressCallback: ({ progress }) => send({ type: 'progress', fraction: progress }),
  });
  await engine.reload(MODEL_ID);
  return '';
}

async function generate({
  system,
  messages,
  schema,
}: Extract<EngineMessage, { type: 'generate' }>['request']): Promise<string> {
  const reply = await engine?.chat.completions.create({
    messages: [{ role: 'system', content: system }, ...messages],
    response_format: { type: 'json_object', schema: JSON.stringify(schema) },
    temperature: 0,
    extra_body: { enable_thinking: false },
  });
  return reply?.choices[0]?.message.content ?? '';
}

async function answer(work: Promise<string>): Promise<void> {
  try {
    send({ type: 'done', text: await work });
  } catch (error) {
    const { name, message } = error instanceof Error ? error : new Error(String(error));
    send({ type: 'failed', name, message });
  }
}

self.addEventListener('message', ({ data }: MessageEvent<EngineMessage>) => {
  if (data.type === 'load') void answer(load(data.library));
  else if (data.type === 'generate') void answer(generate(data.request));
  else void engine?.interruptGenerate();
});
