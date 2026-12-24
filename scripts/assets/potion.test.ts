import { describe, expect, it } from 'vitest';
import { readMatrix } from '../../app/src/suggest/vectors.ts';
import { quantise, readTensor } from './potion.ts';

function safetensors(tensors: Record<string, unknown>, values: Float32Array): Uint8Array {
  const header = new TextEncoder().encode(JSON.stringify(tensors));
  const file = new Uint8Array(8 + header.length + values.byteLength);
  new DataView(file.buffer).setBigUint64(0, BigInt(header.length), true);
  file.set(header, 8);
  file.set(new Uint8Array(values.buffer), 8 + header.length);
  return file;
}

const ROWS = [
  [0.5, -1, 0.25, 0],
  [0.001, 0.002, -0.003, 0.004],
  [0, 0, 0, 0],
];
const values = new Float32Array(ROWS.flat());

describe('quantise', () => {
  it('reads back within half a step of each row, also when it was cut into parts', () => {
    const bytes = quantise(values, 4);
    expect(bytes.length).toBe(3 * 4 + 12);
    const parts = [bytes.slice(0, 7).buffer, bytes.slice(7, 20).buffer, bytes.slice(20).buffer];
    const matrix = readMatrix(parts, 4);
    ROWS.forEach((row, r) => {
      const step = Math.max(...row.map(Math.abs)) / 127;
      row.forEach((value, i) => {
        const read = (matrix.values[r * 4 + i] ?? NaN) * (matrix.scales[r] ?? NaN);
        expect(Math.abs(read - value)).toBeLessThanOrEqual(step / 2 + 1e-7);
      });
    });
  });

  it('uses the whole range in every row, however small its values are', () => {
    const { values: small } = readMatrix([quantise(values, 4).buffer], 4);
    const most = [0, 1].map((row) => Math.max(...small.slice(row * 4, row * 4 + 4).map(Math.abs)));
    expect(most).toEqual([127, 127]);
  });

  it('refuses a file that is not whole', () => {
    const bytes = quantise(values, 4);
    expect(() => readMatrix([bytes.slice(0, -1).buffer], 4)).toThrow('not complete');
    expect(() => readMatrix([], 4)).toThrow('not complete');
  });
});

describe('readTensor', () => {
  const tensor = { dtype: 'F32', shape: [3, 4], data_offsets: [0, 48] };

  it('gives the values and the length of a row', () => {
    const read = readTensor(
      safetensors({ __metadata__: { format: 'pt' }, embeddings: tensor }, values),
    );
    expect(read).toEqual({ values, dims: 4 });
  });

  it.each([
    ['another kind of number', { embeddings: { ...tensor, dtype: 'F16' } }],
    ['a second tensor', { embeddings: tensor, weights: tensor }],
    ['no tensor', {}],
  ])('refuses %s', (_, tensors) => {
    expect(() => readTensor(safetensors(tensors, values))).toThrow('not the expected tensor');
  });
});
