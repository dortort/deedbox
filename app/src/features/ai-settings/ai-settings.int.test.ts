import type { FakeUser } from '@deedbox/fake-google';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { seedVault } from '../../../test/seed.ts';
import type { SeedRole } from '../../../test/seed.ts';
import { world } from '../../../test/world.ts';
import type { World } from '../../../test/world.ts';
import type { App } from '../../app.ts';
import { settle, testLocks } from '../../core/testing.ts';
import { panelsFor } from '../../features.ts';
import aiSettings from './feature.ts';
import {
  choiceOf,
  forgetChoice,
  loadChoice,
  providerHere,
  providers,
  startOnDevice,
  turnOffHere,
  turnOn,
  turnOnHere,
} from '../../ai/active.ts';
import { fakeProvider } from '../../ai/testing/fakeProvider.ts';
import { activeProvider } from '../../ai/types.ts';
import type { ProviderDef } from '../../ai/types.ts';

const KEY = 'sk-ant-very-secret';
const reload = vi.fn();
let stored: Map<string, string>;
let events: EventTarget;
let w: World;
let ann: FakeUser;
const stops: (() => void)[] = [];

beforeEach(() => {
  stored = new Map();
  events = new EventTarget();
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => stored.get(key) ?? null,
    setItem: (key: string, value: string) => void stored.set(key, value),
    removeItem: (key: string) => void stored.delete(key),
  });
  vi.stubGlobal('location', { reload });
  vi.stubGlobal('history', { replaceState: vi.fn() });
  vi.stubGlobal('addEventListener', events.addEventListener.bind(events));
  vi.stubGlobal('removeEventListener', events.removeEventListener.bind(events));
  w = world();
  ann = w.person('ann');
});
afterEach(() => {
  for (const stop of stops.splice(0)) stop();
  reload.mockReset();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const anthropic = providers.find(({ id }) => id === 'anthropic') as ProviderDef;
const choice = { def: anthropic, model: 'claude-sonnet-5-6', key: KEY };

/** As when the page loads: the feature starts with what this browser remembers. */
async function load(app: App): Promise<void> {
  for (const stop of stops.splice(0)) stop();
  const stop = aiSettings.start?.(app);
  if (stop) stops.push(stop);
  await settle();
}

async function turnedOn(): Promise<App> {
  const app = await w.app(ann);
  await load(app);
  await expect(turnOn(app, choice)).resolves.toBe(false);
  expect(reload).toHaveBeenCalledTimes(1);
  await load(app);
  return app;
}

it('finds the adapters, with the models on the device at the end', () => {
  const ids = providers.map(({ id }) => id).filter((id) => id !== 'custom');
  expect(ids).toEqual(['anthropic', 'openai', 'openrouter', 'chrome', 'webgpu']);
});

it('has no provider and asks for none until somebody chooses one', async () => {
  const before = vi.fn();
  const app = await w.app(ann, { before });
  before.mockClear();
  await load(app);
  expect(activeProvider.value).toBeNull();
  expect(before).not.toHaveBeenCalled();
  await loadChoice(app);
  expect(choiceOf(app)).toBeNull();
});

it('is on after the page has loaded again, and follows a new key at once', async () => {
  const app = await turnedOn();
  const first = activeProvider.value;
  expect(first?.id).toBe('anthropic');
  await loadChoice(app);
  await settle();
  expect(activeProvider.value).toBe(first);

  await expect(turnOn(app, { ...choice, key: 'another' })).resolves.toBe(true);
  await settle();
  expect(reload).toHaveBeenCalledTimes(1);
  expect(choiceOf(app)?.key).toBe('another');
  expect(activeProvider.value).not.toBeNull();
  expect(activeProvider.value).not.toBe(first);
});

it('stays off on another device of the same person until it is turned on there', async () => {
  await turnedOn();
  stored.clear();
  const phone = await w.app(ann);
  await load(phone);
  await loadChoice(phone);
  await settle();
  expect(choiceOf(phone)).toMatchObject({ def: { id: 'anthropic' }, key: KEY });
  expect(providerHere.value).toBeNull();
  expect(activeProvider.value).toBeNull();

  turnOnHere('anthropic');
  await load(phone);
  expect(activeProvider.value?.id).toBe('anthropic');
});

it('is off where the account has moved to another provider', async () => {
  const app = await turnedOn();
  stored.set('deedbox.ai', 'openai');
  await load(app);
  expect(choiceOf(app)?.def.id).toBe('anthropic');
  expect(activeProvider.value).toBeNull();
});

it('is turned off here alone, or everywhere together with the key', async () => {
  const app = await turnedOn();
  turnOffHere();
  await load(app);
  expect(activeProvider.value).toBeNull();
  expect(choiceOf(app)?.key).toBe(KEY);

  await forgetChoice(app);
  expect(reload).toHaveBeenCalledTimes(2);
  expect(choiceOf(app)).toBeNull();
  // Not even an earlier version of the file may hold it.
  expect([...w.google.files.values()].map(({ name }) => name)).not.toContain('ai.json');
});

it('goes off when another tab turns it off, and when the person signs out', async () => {
  const app = await turnedOn();
  const changed = (newValue: string | null) =>
    events.dispatchEvent(Object.assign(new Event('storage'), { key: 'deedbox.ai', newValue }));
  changed('anthropic');
  expect(activeProvider.value).not.toBeNull();
  changed(null);
  expect(activeProvider.value).toBeNull();

  await load(app);
  expect(activeProvider.value).not.toBeNull();
  await app.auth.signOut();
  await settle();
  expect(activeProvider.value).toBeNull();
  expect(stored.has('deedbox.ai')).toBe(false);
});

it('starts a model on this device by itself only when it needs no download', async () => {
  let state: Awaited<ReturnType<ProviderDef['state']>> = 'downloadable';
  const def: ProviderDef = {
    id: 'chrome',
    label: 'Chrome',
    defaultModel: '',
    needsKey: false,
    state: async () => state,
    create: async (o) => {
      o.onProgress?.(1);
      return fakeProvider([], { id: 'chrome' });
    },
  };
  const all = providers as ProviderDef[];
  const shipped = [...all];
  all.splice(0, all.length, def);
  try {
    const app = await w.app(ann);
    await load(app);
    await turnOn(app, { def, model: '', key: '' });
    await load(app);
    expect(activeProvider.value).toBeNull();
    const progress = vi.fn();
    await startOnDevice({ def, model: '', key: '' }, progress);
    expect(progress).toHaveBeenCalledWith(1);
    expect(activeProvider.value?.id).toBe('chrome');
    state = 'ready';
    await load(app);
    expect(activeProvider.value?.id).toBe('chrome');
  } finally {
    all.splice(0, all.length, ...shipped);
  }
});

it('leaves the key in Drive alone: not in the cache or the logs', async () => {
  const logs = (['log', 'info', 'warn', 'error', 'debug'] as const).map((name) =>
    vi.spyOn(console, name).mockImplementation(() => {}),
  );
  const locks = testLocks();
  const app = await w.app(ann, { name: 'laptop', locks });
  await load(app);
  await turnOn(app, choice);
  await load(app);
  vi.stubGlobal('fetch', async () => {
    const error = { type: 'authentication_error', message: `invalid x-api-key ${KEY}` };
    return Response.json({ error }, { status: 401 });
  });
  const failed = await activeProvider.value
    ?.generateStructured({
      system: '',
      messages: [],
      schema: { type: 'object' },
      signal: new AbortController().signal,
    })
    .catch((error: unknown) => error);
  expect(failed).toMatchObject({ kind: 'key' });

  const put = vi.spyOn(IDBObjectStore.prototype, 'put');
  await turnOn(app, { ...choice, model: 'other' });
  await settle();
  const kept = await app.cache.loadVault('private');
  const said = logs.flatMap((log) => log.mock.calls.map((call) => call.map(String).join(' ')));
  const places = [
    [...stored.values()].join(' '),
    String((failed as Error).stack),
    JSON.stringify(kept),
    JSON.stringify(put.mock.calls),
    ...said,
  ];
  for (const place of places) expect(place).not.toContain(KEY);
  expect(kept.map(({ item }) => item.name)).not.toContain('ai.json');
  const file = [...w.google.files.values()].find(({ name }) => name === 'ai.json');
  expect(new TextDecoder().decode(file?.content)).toContain(KEY);
});

it.each<SeedRole>(['full', 'partial-view', 'partial-edit'])(
  'belongs to the person, so a %s member chooses too',
  async (as) => {
    const ref = await seedVault(w.google, ann, { name: 'Home' }, { as });
    const vault = await w.open(ann, ref);
    expect(panelsFor('settings.section', { vault }).map(({ id }) => id)).toContain('ai');
    const { app } = vault;
    await load(app);
    await turnOn(app, choice);
    await load(app);
    expect(activeProvider.value?.id).toBe('anthropic');
  },
);
