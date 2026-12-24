import type { AiProvider } from './types.ts';

/** The address of a custom endpoint is a setting of the build instead. */
export const aiHosts: Readonly<Partial<Record<AiProvider['id'], readonly string[]>>> = {
  anthropic: ['https://api.anthropic.com'],
  openai: ['https://api.openai.com'],
  openrouter: ['https://openrouter.ai'],
  // Only for downloading the model. Its files are redirected to a region of the second host.
  webgpu: ['https://huggingface.co', 'https://*.hf.co'],
};
