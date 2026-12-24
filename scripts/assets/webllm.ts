import { createHash } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { build } from 'vite';
import { LIBRARY } from '../../app/src/ai/providers/webgpu/model.ts';
import { root } from '../lib.ts';

const isIntact = (bytes: Uint8Array) =>
  createHash('sha256').update(bytes).digest('hex') === LIBRARY.sha256;

async function library(cacheDir: string): Promise<Uint8Array> {
  const cached = join(cacheDir, `${LIBRARY.sha256}.wasm`);
  if (existsSync(cached)) {
    const kept = readFileSync(cached);
    if (isIntact(kept)) return kept;
  }
  const response = await fetch(LIBRARY.url);
  if (!response.ok) throw new Error(`${LIBRARY.url} answered ${response.status}`);
  const bytes = new Uint8Array(await response.arrayBuffer());
  if (!isIntact(bytes)) throw new Error(`${LIBRARY.url} is not the file it was`);
  writeFileSync(cached, bytes);
  return bytes;
}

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
  writeFileSync(join(outDir, LIBRARY.file), await library(cacheDir));
}
