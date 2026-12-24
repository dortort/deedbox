import type { AiProvider } from '../../types.ts';

export const MODEL_ID = 'Qwen3.5-2B-q4f16_1-MLC';

/** One revision for ever: what this address gives cannot change after a release. */
export const MODEL_URL = `https://huggingface.co/mlc-ai/${MODEL_ID}/resolve/dd74e9c8a20c4546df85c844103bff87b6dcacad/`;

/** All that the browser downloads and keeps. */
export const MODEL_BYTES = 1_072_300_000;

/** In tokens, instructions and answer included. */
export const CONTEXT_TOKENS = 4096;

/** The compiled operations of the model, which its authors publish in another place than its weights. */
export const LIBRARY = {
  file: 'model.wasm',
  url: 'https://raw.githubusercontent.com/mlc-ai/binary-mlc-llm-libs/b8abdcc3cf23f1ad9ad72c865377d246961ffdc4/web-llm-models/v0_2_87/base/Qwen3.5-2B-q4f16_1_cs1k-webgpu.wasm',
  sha256: 'f3b3c89c5040e600982320307bf15431d6db3f2b719f1d42240df808a1803fd3',
};

type Request = Omit<Parameters<AiProvider['generateStructured']>[0], 'signal'>;

/** What the worker is told. It answers `load` and `generate`, one at a time. `stop` cuts the second short. */
export type EngineMessage =
  { type: 'load'; library: string } | { type: 'generate'; request: Request } | { type: 'stop' };

export type EngineAnswer =
  | { type: 'progress'; fraction: number }
  | { type: 'done'; text: string }
  | { type: 'failed'; name: string; message: string };
