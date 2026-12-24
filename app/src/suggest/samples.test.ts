import { join } from 'node:path';
import { categoryOf, registry } from '@deedbox/registry';
import { Tokenizer } from '@huggingface/tokenizers';
import { describe, expect, it } from 'vitest';
import { potionFiles } from '../../../scripts/assets/potion.ts';
import { bestRecordType, rankTypes, typeChoicesOf } from './classify.ts';
import type { Embed } from './embed.ts';
import { SAMPLES } from './samples.testing.ts';
import { MODEL, readMatrix, vectorOf } from './vectors.ts';

const CACHE = join(import.meta.dirname, '../../../.cache/assets');
const UNKNOWN = 1;

async function realModel(): Promise<Embed> {
  const { matrix: bytes, tokenizer: settings } = await potionFiles(CACHE);
  const matrix = readMatrix([bytes.buffer], MODEL.dims);
  const tokenizer = new Tokenizer(JSON.parse(settings.toString()) as object, {});
  return async (texts) =>
    texts.map((text) => {
      const { ids } = tokenizer.encode(text, { add_special_tokens: false });
      return vectorOf(
        matrix,
        ids.filter((id) => id !== UNKNOWN),
      );
    });
}

it('covers every category', () => {
  expect(SAMPLES.length).toBeGreaterThanOrEqual(60);
  const covered = new Set(SAMPLES.map(({ docType }) => categoryOf(docType)?.id));
  expect(covered).toEqual(new Set(registry.categories.map(({ id }) => id)));
});

describe('with the model', { timeout: 120_000 }, () => {
  it('has the type first for 3 of 4 samples, and among the first three for 9 of 10', async () => {
    const embed = await realModel();
    const places = await Promise.all(
      SAMPLES.map(async ({ docType, text }) => {
        const { documents } = await rankTypes([text], embed);
        return documents.findIndex(({ id }) => id === docType);
      }),
    );
    const within = (n: number) =>
      places.filter((place) => place >= 0 && place < n).length / SAMPLES.length;
    expect(within(1)).toBeGreaterThanOrEqual(0.75);
    expect(within(3)).toBeGreaterThanOrEqual(0.9);
  });

  it('knows the kind of record in 9 of 10 samples', async () => {
    const embed = await realModel();
    const telling = SAMPLES.filter(({ pageType }) => pageType);
    const right = await Promise.all(
      telling.map(async ({ docType, pageType, text }) => {
        return bestRecordType(await rankTypes([text], embed), docType) === pageType;
      }),
    );
    expect(right.filter(Boolean).length / telling.length).toBeGreaterThanOrEqual(0.9);
  });

  it.each([
    'Preheat the oven to 200 degrees. Mix flour, butter and sugar, then bake for 25 minutes.',
    'The home side scored twice in the second half after a corner.',
    'IMG 2041',
  ])('says nothing about %o', async (text) => {
    expect((await rankTypes([text], await realModel())).documents).toEqual([]);
  });

  it('is sure of one type for half of the samples, and hardly ever wrong about it', async () => {
    const embed = await realModel();
    const sure = await Promise.all(
      SAMPLES.map(async ({ docType, text }) => {
        const [first, second] = typeChoicesOf(await rankTypes([text], embed));
        return first && !second ? [first.id === docType] : [];
      }),
    );
    expect(sure.flat().length / SAMPLES.length).toBeGreaterThanOrEqual(0.5);
    expect(sure.flat().filter((isRight) => !isRight).length).toBeLessThanOrEqual(1);
  });

  it.each([
    'Garden sale. Everything must go.',
    'House for sale. Three bedrooms, garden. Open day Saturday.',
  ])('asks about %o, which is only a little like a type', async (text) => {
    expect(typeChoicesOf(await rankTypes([text], await realModel()))).toHaveLength(3);
  });
});
