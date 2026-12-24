import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { MODEL, matrixPart } from '../../app/src/suggest/vectors.ts';

const SOURCE =
  'https://huggingface.co/minishlab/potion-base-8M/resolve/bf8b056651a2c21b8d2565580b8569da283cab23';
const FILES = {
  'model.safetensors': 'f65d0f325faadc1e121c319e2faa41170d3fa07d8c89abd48ca5358d9a223de2',
  'tokenizer.json': 'e67e803f624fb4d67dea1c730d06e1067e1b14d830e2c2202569e3ef0f70bb50',
};

const LICENCE = `potion-base-8M (https://huggingface.co/minishlab/potion-base-8M), stored here with less precision

MIT License

Copyright (c) 2024 Thomas van Dongen

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
`;

const sha256 = (...parts: Uint8Array[]) => {
  const hash = createHash('sha256');
  for (const part of parts) hash.update(part);
  return hash.digest('hex');
};

async function download(name: keyof typeof FILES, cacheDir: string): Promise<Buffer> {
  const file = join(cacheDir, `potion-${FILES[name].slice(0, 12)}-${name}`);
  if (existsSync(file)) {
    const cached = readFileSync(file);
    if (sha256(cached) === FILES[name]) return cached;
  }
  const response = await fetch(`${SOURCE}/${name}`);
  if (!response.ok) throw new Error(`${name} answered ${response.status}`);
  const bytes = Buffer.from(await response.arrayBuffer());
  if (sha256(bytes) !== FILES[name]) throw new Error(`${name} is not the file that was pinned`);
  // Tests that run at the same time must not read half a file.
  const unfinished = `${file}.${process.pid}`;
  mkdirSync(cacheDir, { recursive: true });
  writeFileSync(unfinished, bytes);
  renameSync(unfinished, file);
  return bytes;
}

/** The only tensor of a safetensors file, and how many values one row has. */
export function readTensor(file: Uint8Array): { values: Float32Array; dims: number } {
  const bytes = new Uint8Array(file).buffer;
  const headerEnd = 8 + Number(new DataView(bytes).getBigUint64(0, true));
  const header = JSON.parse(new TextDecoder().decode(bytes.slice(8, headerEnd))) as Record<
    string,
    { dtype: string; shape: [number, number] }
  >;
  const [tensor, ...rest] = Object.entries(header).flatMap(([name, value]) =>
    name === '__metadata__' ? [] : [value],
  );
  if (tensor?.dtype !== 'F32' || rest.length > 0) throw new Error('not the expected tensor');
  return { values: new Float32Array(bytes.slice(headerEnd)), dims: tensor.shape[1] };
}

/** One byte per value, scaled so that the largest value of each row uses the whole range. */
export function quantise(values: Float32Array, dims: number): Uint8Array<ArrayBuffer> {
  const rows = values.length / dims;
  const bytes = new Uint8Array(rows * Float32Array.BYTES_PER_ELEMENT + values.length);
  const scales = new Float32Array(bytes.buffer, 0, rows);
  const small = new Int8Array(bytes.buffer, rows * Float32Array.BYTES_PER_ELEMENT);
  for (let row = 0; row < rows; row += 1) {
    const start = row * dims;
    const most = values.subarray(start, start + dims).reduce((a, b) => Math.max(a, Math.abs(b)), 0);
    const scale = most / 127 || 1;
    scales[row] = scale;
    for (let i = start; i < start + dims; i += 1) small[i] = Math.round((values[i] ?? 0) / scale);
  }
  return bytes;
}

export async function potionFiles(
  cacheDir: string,
): Promise<{ matrix: Uint8Array<ArrayBuffer>; tokenizer: Buffer }> {
  const { values, dims } = readTensor(await download('model.safetensors', cacheDir));
  if (dims !== MODEL.dims) throw new Error(`the model has ${dims} dimensions`);
  return { matrix: quantise(values, dims), tokenizer: await download('tokenizer.json', cacheDir) };
}

/**
 * The language model that compares a document with the kinds of documents. It is cut into parts, so
 * that a slow connection sees progress although the service worker checks each file as a whole.
 */
export default async function potion(outDir: string, cacheDir: string): Promise<void> {
  const { matrix, tokenizer } = await potionFiles(cacheDir);
  const folder = sha256(matrix, tokenizer).slice(0, 16);
  if (folder !== MODEL.folder)
    throw new Error(`the app looks for the model in another folder than ${folder}`);
  const target = join(outDir, folder);
  mkdirSync(target, { recursive: true });
  const size = Math.ceil(matrix.length / MODEL.parts);
  for (let n = 0; n < MODEL.parts; n += 1) {
    writeFileSync(join(target, matrixPart(n)), matrix.subarray(n * size, (n + 1) * size));
  }
  writeFileSync(join(target, MODEL.tokenizer), tokenizer);
  writeFileSync(join(outDir, 'LICENSE.txt'), LICENCE);
}
