/** The files that `scripts/assets/potion.ts` writes. The folder is named after their content. */
export const MODEL = {
  folder: 'e873a69645783f0c',
  parts: 8,
  tokenizer: 'tokenizer.json',
  dims: 256,
};

export const matrixPart = (n: number) => `matrix-${n}.bin`;

/** One row per token: a scale for all rows, then the values of each as whole numbers. */
export interface Matrix {
  dims: number;
  scales: Float32Array;
  values: Int8Array;
}

/** Takes the parts of the file as they were cut. */
export function readMatrix(parts: readonly ArrayBuffer[], dims: number): Matrix {
  const size = parts.reduce((total, part) => total + part.byteLength, 0);
  const rows = size / (dims + Float32Array.BYTES_PER_ELEMENT);
  if (!Number.isInteger(rows) || rows === 0) throw new Error('the model file is not complete');
  const bytes = new Uint8Array(size);
  let at = 0;
  for (const part of parts) {
    bytes.set(new Uint8Array(part), at);
    at += part.byteLength;
  }
  return {
    dims,
    scales: new Float32Array(bytes.buffer, 0, rows),
    values: new Int8Array(bytes.buffer, rows * Float32Array.BYTES_PER_ELEMENT),
  };
}

/** The sum of the rows of its tokens, at length 1. A text without known tokens stays all zero. */
export function vectorOf(
  { dims, scales, values }: Matrix,
  tokens: readonly number[],
): Float32Array<ArrayBuffer> {
  const sum = new Float32Array(dims);
  for (const token of tokens) {
    const scale = scales[token] ?? 0;
    const row = values.subarray(token * dims, (token + 1) * dims);
    for (let i = 0; i < dims; i += 1) sum[i] = (sum[i] ?? 0) + (row[i] ?? 0) * scale;
  }
  const length = Math.hypot(...sum) || 1;
  return sum.map((value) => value / length);
}

/** Between -1 and 1 for vectors of length 1. */
export function similarity(a: Float32Array, b: Float32Array): number {
  return a.reduce((sum, value, i) => sum + value * (b[i] ?? 0), 0);
}

export type ToWorker = { load: string } | { id: number; texts: readonly string[] };
export type FromWorker =
  | { progress: number }
  | { ready: true }
  | { failed: string }
  | { id: number; vectors: Float32Array<ArrayBuffer>[] };
