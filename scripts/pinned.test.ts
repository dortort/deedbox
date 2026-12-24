import { mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { pinnedFile, sha256 } from './pinned.ts';

const URL_OF_MODEL = 'https://models.example/model.bin';
const model = Buffer.from('a model');
const hash = sha256(model);
const answer = vi.fn<typeof fetch>();
let dir: string;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'pinned-'));
  vi.stubGlobal('fetch', answer);
  answer.mockImplementation(async () => new Response(model));
});
afterEach(() => {
  rmSync(dir, { recursive: true });
  vi.unstubAllGlobals();
  answer.mockReset();
});

it('is downloaded once, and again when the kept copy is damaged', async () => {
  const cache = join(dir, 'cache');
  expect(await pinnedFile(URL_OF_MODEL, hash, cache)).toEqual(model);
  expect(await pinnedFile(URL_OF_MODEL, hash, cache)).toEqual(model);
  expect(answer).toHaveBeenCalledTimes(1);
  writeFileSync(join(cache, hash), 'half a');
  expect(await pinnedFile(URL_OF_MODEL, hash, cache)).toEqual(model);
  expect(answer).toHaveBeenCalledTimes(2);
});

it('is refused and not kept when it is another file, or none', async () => {
  answer.mockImplementation(async () => new Response('another model'));
  await expect(pinnedFile(URL_OF_MODEL, hash, dir)).rejects.toThrow('not the file');
  answer.mockImplementation(async () => new Response(model, { status: 503 }));
  await expect(pinnedFile(URL_OF_MODEL, hash, dir)).rejects.toThrow('answered 503');
  expect(readdirSync(dir)).toEqual([]);
});
