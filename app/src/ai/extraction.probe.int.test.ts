import type { FakeUser } from '@deedbox/fake-google';
import { docType, pageType } from '@deedbox/registry';
import type { FieldValue } from '@deedbox/registry/fields.ts';
import { normaliseField } from '@deedbox/registry/fields.ts';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { seedVault } from '../../test/seed.ts';
import { world } from '../../test/world.ts';
import type { World } from '../../test/world.ts';
import type { ProbeContext } from '../checks/probe.ts';
import { providers } from './active.ts';
import probes from './extraction.probe.ts';
import { samples } from './samples/index.ts';
import type { Sample } from './samples/index.ts';
import { fakeProvider, reading } from './testing/fakeProvider.ts';
import type { FakeProvider, Reply } from './testing/fakeProvider.ts';
import { activeProvider, AiError } from './types.ts';
import type { ProviderDef } from './types.ts';

const total = samples.reduce((sum, { fields }) => sum + Object.keys(fields).length, 0);
let w: World;
let ann: FakeUser;
beforeEach(() => {
  w = world();
  ann = w.person('ann');
});
afterEach(() => {
  activeProvider.value = null;
});

async function run(o: { vault?: false } = {}) {
  const vault = await w.open(ann, await seedVault(w.google, ann, { name: 'Home' }));
  const c = {
    app: vault.app,
    vault: o.vault === false ? null : vault,
    signal: new AbortController().signal,
  };
  return probes[0]?.run(c as unknown as ProbeContext);
}

/** In the form that the prompt asks for. */
function written(value: FieldValue): string {
  if (typeof value !== 'object') return String(value);
  if (Array.isArray(value)) return value.map(String).join('\n');
  if ('amount' in value) return `${value.amount} ${value.currency}`;
  const { lines, city, region, postcode, country } = value;
  return [lines.join('\n'), city, region, postcode, country].join(';');
}

/** Reads each sample as somebody would who knows the answers, or leaves out what `keep` refuses. */
const reader =
  (keep: (key: string, sample: Sample) => boolean): Reply =>
  ({ messages }) => {
    const sample = samples.find(({ pages }) => messages[0]?.content.includes(pages[0] ?? '?'));
    if (!sample) throw new Error('no such sample');
    const kept = Object.entries(sample.fields).filter(([key]) => keep(key, sample));
    return reading({
      typeId: sample.type,
      documentTypeId: sample.documentType,
      fields: kept.map(([key, value]) => ({ key, value: written(value), page: 1, quote: '' })),
    });
  };
const turnOn = (reply: Reply): FakeProvider => {
  const ai = fakeProvider([reply]);
  activeProvider.value = ai;
  return ai;
};

it('has samples whose answers fit the registry', () => {
  expect(samples.length).toBeGreaterThanOrEqual(5);
  for (const { candidates, documentType, fields, type } of samples) {
    expect(candidates).toHaveLength(5);
    expect(candidates.map((id) => pageType(id)?.id)).toEqual(candidates);
    expect(docType(documentType)?.pageTypes).toContain(type);
    for (const [key, value] of Object.entries(fields)) {
      const def = pageType(type)?.fields.find((field) => field.key === key);
      expect([key, def && normaliseField(def, value)]).toEqual([key, value]);
    }
  }
});

it('confirms a provider that reads everything', async () => {
  const ai = turnOn(reader(() => true));
  const result = await run();
  expect(result?.outcome).toBe('confirmed');
  expect(result?.detail).toContain(`anthropic: ${total} of ${total} fields`);
  // One sample is of a type that no guess names, so it is asked about twice.
  expect(ai.requests).toHaveLength(samples.length + 1);
});

it('refuses one that reads too little, and says how much it was', async () => {
  const skipped = (key: string) => key !== 'startDate' && key !== 'phone';
  turnOn(reader((key) => skipped(key)));
  expect((await run())?.outcome).toBe('confirmed');

  turnOn(reader((_, { id }) => id === 'passport'));
  const result = await run();
  expect(result).toMatchObject({ outcome: 'refused' });
  expect(result?.detail).toContain(`7 of ${total} fields`);
  expect(result?.data).toMatchObject({
    anthropic: expect.arrayContaining([
      expect.objectContaining({ sample: 'passport', right: 7, total: 7, typeRight: true }),
      expect.objectContaining({ sample: 'car-policy', right: 0, typeRight: true }),
    ]),
  });
});

it('gives a provider that refuses nothing, and names the reason', async () => {
  turnOn(new AiError('refused'));
  const result = await run();
  expect(result).toMatchObject({ outcome: 'refused' });
  expect(result?.detail).toContain(`0 of ${total} fields`);
  expect(result?.data).toMatchObject({
    anthropic: samples.map(({ id }) => ({ sample: id, right: 0, error: 'refused' })),
  });
});

it('also tries the models that are on this device', async () => {
  const local: ProviderDef = {
    id: 'chrome',
    label: 'Chrome',
    defaultModel: '',
    needsKey: false,
    state: async () => 'ready',
    create: async () => fakeProvider([reader(() => true)], { id: 'chrome', maxInputChars: 12_000 }),
  };
  (providers as ProviderDef[]).push(local);
  try {
    turnOn(reader(() => true));
    expect(Object.keys((await run())?.data ?? {})).toEqual(['anthropic', 'chrome']);
  } finally {
    (providers as ProviderDef[]).pop();
  }
});

it('asks for a provider and a household first, and passes other failures on', async () => {
  await expect(run()).resolves.toMatchObject({ outcome: 'failed' });
  turnOn(reader(() => true));
  await expect(run({ vault: false })).resolves.toMatchObject({ outcome: 'failed' });
  turnOn(new TypeError('a mistake of ours'));
  await expect(run()).rejects.toThrow('a mistake of ours');
});
