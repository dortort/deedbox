import { signal } from '@preact/signals';
import { categoryOf, pageType } from '@deedbox/registry';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { Model, Page } from '../vault/model.ts';

const DOG = new Float32Array([1, 0]);
const OTHER = new Float32Array([0, 1]);
/** Knows one thing: that a dog is a pet. */
const embed = vi.fn(async (texts: readonly string[]) =>
  texts.map((text) => (/dog|pet/i.test(text) ? DOG : OTHER)),
);

function pageOf(id: string, type: string, title: string, archived = false): Page {
  const register = (v: unknown) => ({ v, t: '2027-01-01T00:00:00.000Z', by: 'ann' });
  const doc = {
    title: register(title),
    notes: register(null),
    archived: register(archived),
    fields: {},
    accounts: {},
    accountNumbers: {},
  };
  const category = categoryOf(type)?.id ?? '';
  return { id, title, category, type: pageType(type) ?? null, doc } as unknown as Page;
}

const PAGES = [
  pageOf('old', 'family.pet', 'Bello', true),
  pageOf('rex', 'family.pet', 'Rex'),
  pageOf('bills', 'contacts.company', 'Dogger Energy'),
  pageOf('car', 'property.vehicle', 'Toyota'),
];

let modules: {
  semantic: typeof import('./semantic.ts');
  embed: typeof import('./embed.ts');
  search: typeof import('../search/index.ts');
};

beforeEach(async () => {
  vi.resetModules();
  embed.mockClear();
  modules = {
    semantic: await import('./semantic.ts'),
    embed: await import('./embed.ts'),
    search: await import('../search/index.ts'),
  };
});
afterEach(() => vi.unstubAllGlobals());

function household() {
  const pages = signal(new Map(PAGES.map((page) => [page.id, page])));
  const model = { pages, files: signal(new Map()) } as unknown as Model;
  const index = modules.search.searchIndex({ model });
  const find = (query: string) =>
    index.search(query).map((one) => (one.kind === 'page' ? one.page.id : one.file.id));
  return { pages, find };
}

it('adds what is about the same below what has the words, and the archive stays last', async () => {
  const { find } = household();
  expect(find('dogg')).toEqual(['bills']);
  await modules.semantic.startRelated();
  modules.embed.embedder.value = embed;
  expect(find('dogg')).toEqual(['bills']);
  await vi.waitFor(() => expect(find('dogg')).toEqual(['bills', 'rex', 'old']));
});

it('asks once for each query and each record, and again for a record that changed', async () => {
  const { pages, find } = household();
  await modules.semantic.startRelated();
  modules.embed.embedder.value = embed;
  find('dogs');
  await vi.waitFor(() => expect(find('dogs')).toContain('rex'));
  expect(embed).toHaveBeenCalledTimes(1);

  pages.value = new Map([
    ...pages.value,
    ['car', pageOf('car', 'property.vehicle', 'Dog trailer')],
  ]);
  await vi.waitFor(() => expect(find('dogs')).toContain('car'));
  expect(embed.mock.calls.map(([texts]) => texts.length)).toEqual([5, 2]);
});

it('leaves out records about something else, and queries that are hardly begun', async () => {
  const { find } = household();
  await modules.semantic.startRelated();
  modules.embed.embedder.value = embed;
  find('hound dog');
  await vi.waitFor(() => expect(find('hound dog')).toEqual(['rex', 'bills', 'old']));
  expect(find('do')).toEqual(['bills']);
  expect(embed.mock.calls.flatMap(([texts]) => texts)).not.toContain('do');
});

it.each([
  ['loads the model', 'that is on this device', true],
  ['downloads nothing', 'when it is not', false],
])('%s %s', async (_, __, isStored) => {
  vi.stubGlobal('document', { baseURI: 'https://deedbox.test/app/' });
  const match = vi.fn(async () => (isStored ? new Response() : undefined));
  vi.stubGlobal('caches', { match });
  const load = vi.spyOn(console, 'warn').mockReturnValue();
  await modules.semantic.startRelated();
  expect(match).toHaveBeenCalledWith(
    expect.stringMatching(/\/vendor\/potion\/\w+\/matrix-7\.bin$/),
    {
      ignoreSearch: true,
    },
  );
  // There is no worker here, so an attempt to load ends as failed.
  expect(modules.embed.modelState.value.status).toBe(isStored ? 'failed' : 'idle');
  expect(load).toHaveBeenCalledTimes(isStored ? 1 : 0);
  load.mockRestore();
});
