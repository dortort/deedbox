import { cpSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { build } from 'vite';
import { LIBRARY } from '../../app/src/ai/providers/webgpu/model.ts';
import { root } from '../lib.ts';
import { pinnedFile } from '../pinned.ts';

/**
 * The engine of the model that runs on WebGPU. It is not among the chunks of the app, because those
 * are kept for offline use on every device, and few people turn this model on.
 */
export default async function webllm(outDir: string, cacheDir: string): Promise<void> {
  await build({
    configFile: false,
    root: join(root, 'app'),
    publicDir: false,
    logLevel: 'warn',
    build: {
      outDir,
      emptyOutDir: false,
      target: 'baseline-widely-available',
      chunkSizeWarningLimit: 7000,
      rolldownOptions: {
        input: join(root, 'app/src/ai/providers/webgpu/engine.worker.ts'),
        output: { format: 'iife', entryFileNames: 'engine.js' },
      },
    },
  });
  const library = await pinnedFile(LIBRARY.url, LIBRARY.sha256, cacheDir);
  writeFileSync(join(outDir, LIBRARY.file), library);
  cpSync(join(import.meta.dirname, 'webllm-licences.txt'), join(outDir, 'LICENSES.txt'));
}
