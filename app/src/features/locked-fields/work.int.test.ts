import { signal } from '@preact/signals';
import type { FakeUser } from '@deedbox/fake-google';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { seedVault } from '../../../test/seed.ts';
import type { SeedRole, VaultSpec } from '../../../test/seed.ts';
import { world } from '../../../test/world.ts';
import type { World } from '../../../test/world.ts';
import type { Json } from '../../core/json.ts';
import { settle } from '../../core/testing.ts';
import { panelsFor } from '../../features.ts';
import type { SlotProps } from '../../feature.ts';
import { createJobs } from '../../jobs/runner.ts';
import { fieldLock, requestUnlock } from '../../vault/fieldLock.ts';
import { newCode } from '../../vault/fieldLockCode.ts';
import {
  changeKey,
  changePassphrase,
  turnOff,
  turnOn,
  unlock,
} from '../../vault/fieldLockSetup.ts';
import { locksOf } from '../../vault/fieldLockState.ts';
import type { LocksConfig, PageDoc } from '../../vault/formats.ts';
import type { OpenVault } from '../../vault/open.ts';
import { outstanding, sealVault, uncleaned } from '../../vault/seal.ts';
import feature from './feature.ts';
import { begin, beginPassphrase, overtaken, work } from './work.ts';

// Each of them derives keys from passphrases.
vi.setConfig({ testTimeout: 60_000 });

const passphrase = 'heron under the harbour roof';
const spec: VaultSpec = {
  name: 'Rivers',
  pages: [
    { id: 'alarm', type: 'passwords.code', title: 'Alarm', fields: { code: 'heron-4711' } },
    { id: 'safe', type: 'passwords.code', title: 'Safe' },
  ],
};

let w: World;
let ann: FakeUser;
let v: OpenVault;
let code: string;
const open = signal<OpenVault | null>(null);
const stops: (() => void)[] = [];

const inTime = async <T>(task: Promise<T>): Promise<T> => {
  const state = { isDone: false };
  void Promise.allSettled([task]).then(() => (state.isDone = true));
  while (!state.isDone) await w.clock.advance(20_000);
  return task;
};
const never = new AbortController().signal;
const on = (at: OpenVault) => turnOn(at, { passphrase, code }, never);
const fieldOf = (id: string) => {
  const recordId = v.model.pages.peek().get(id)?.recordId ?? '';
  const text = new TextDecoder().decode(w.google.files.get(recordId)?.content);
  return (JSON.parse(text) as PageDoc).fields['code'];
};

async function start(as?: SeedRole) {
  v = await w.open(ann, await seedVault(w.google, ann, spec, as ? { as } : {}));
  open.value = v;
  const stop = feature.start?.({ ...v.app, vault: open });
  if (typeof stop === 'function') stops.push(stop);
}

beforeEach(async () => {
  vi.stubGlobal('window', new EventTarget());
  w = world();
  ann = w.person('ann');
  code = await newCode();
});
afterEach(() => {
  for (const stop of stops.splice(0)) stop();
  open.value = null;
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

it('locks what is stored, and what somebody writes later without the key', async () => {
  await start();
  await begin(v, (stop, onWritten) => turnOn(v, { passphrase, code }, stop, onWritten));
  expect(work.value).toEqual({ step: 'confirm' });
  await vi.waitFor(async () => {
    await w.clock.advance(20_000);
    expect(fieldOf('alarm')).toHaveProperty('e');
    expect(outstanding(v)).toEqual([]);
    expect(uncleaned(v)).toEqual({});
    expect(work.value).toBeNull();
  }, 30_000);

  // As from a device that has not heard of the lock.
  const fileId = v.model.pages.peek().get('safe')?.recordId ?? '';
  await v.docs.edit({ fileId }, (e) => e.set(['fields', 'code'], 'maple-22'));
  expect(outstanding(v)).toHaveLength(1);
  await vi.waitFor(async () => {
    await w.clock.advance(20_000);
    expect(fieldOf('safe')).toHaveProperty('e');
  }, 30_000);
});

it('gives the key up when the household is closed', async () => {
  await start();
  await inTime(on(v));
  expect(fieldLock.peek()).not.toBeNull();
  expect(requestUnlock.peek()).not.toBeNull();
  open.value = null;
  expect(fieldLock.peek()).toBeNull();
  expect(requestUnlock.peek()).toBeNull();
});

it('keeps the key when only the passphrase is new, and drops it with a new key', async () => {
  await start();
  await inTime(on(v));
  const lock = fieldLock.peek();
  const other = 'lantern beside the old mill';
  await inTime(changePassphrase(v, { passphrase }, other, never));
  expect(fieldLock.peek()).toBe(lock);
  // The key was in use here before, so nobody has to wait until Drive has confirmed it.
  fieldLock.value = null;
  await unlock(v, { passphrase: other }, never);
  expect(fieldLock.peek()?.kid).toBe(lock?.kid);

  const changing = changeKey(v, { passphrase: other }, { passphrase, code }, never);
  await settle();
  await inTime(changing);
  expect(fieldLock.peek()?.kid).not.toBe(lock?.kid);
});

it('drops the key when somebody else turns the locked fields on again', async () => {
  await start();
  await inTime(on(v));
  await turnOff(v);
  expect(fieldLock.peek()).not.toBeNull();
  const [file] = v.model.items('vaultdoc');
  const config = { ...(locksOf(v.model.vault.peek()) as LocksConfig) };
  delete config.off;
  await v.docs.edit({ fileId: file?.id ?? '' }, (e) => e.set(['locks'], config as unknown as Json));
  expect(fieldLock.peek()).toBeNull();
});

it('says that somebody else has won only once this person has a sheet for nothing', async () => {
  await start();
  await inTime(on(v));
  const refused = begin(v, (stop, onWritten) => turnOn(v, { passphrase, code }, stop, onWritten));
  await expect(refused).rejects.toMatchObject({ problem: 'overtaken' });
  expect(overtaken.value).toBeNull();

  const { LocksError } = await import('../../vault/fieldLockState.ts');
  await begin(v, async (_, onWritten) => {
    onWritten();
    throw new LocksError('overtaken');
  });
  await settle();
  expect(overtaken.value).toBe('locks');
  expect(work.value).toBeNull();
  await beginPassphrase(async (_, onWritten) => {
    onWritten();
    throw new LocksError('overtaken');
  });
  await settle();
  expect(overtaken.value).toBe('passphrase');
});

it('the job deletes the old versions that another device had to leave', async () => {
  v = await w.open(ann, await seedVault(w.google, ann, spec));
  await inTime(on(v));
  // It ends before the time after which old versions may go.
  const breaking = new AbortController();
  const sealing = sealVault(v, breaking.signal).catch(() => {});
  await w.clock.advance(20_000);
  breaking.abort();
  await sealing;
  expect(outstanding(v)).toEqual([]);
  expect(uncleaned(v)).not.toEqual({});

  fieldLock.value = null;
  const running = createJobs(v, feature.jobs ?? []);
  await inTime(running.request('seal'));
  running.stop();
  expect(uncleaned(v)).toEqual({});
});

it.each<[SeedRole, boolean]>([
  ['full', true],
  ['partial-edit', false],
  ['partial-view', false],
])('%s', async (as, isFull) => {
  await start(as);
  const page = v.model.pages.peek().get('alarm');
  const inSettings = { vault: v } as unknown as SlotProps['settings.section'];
  const onPage = { vault: v, page } as unknown as SlotProps['page.section'];
  const count = isFull ? 1 : 0;
  expect(panelsFor('settings.section', inSettings, [feature])).toHaveLength(count);
  expect(panelsFor('page.section', onPage, [feature])).toHaveLength(count);
  const turning = inTime(on(v)).then(
    () => 'on',
    (error: { kind: string }) => error.kind,
  );
  expect(await turning).toBe(isFull ? 'on' : 'no-access');
  expect(requestUnlock.peek() !== null).toBe(isFull);
});
