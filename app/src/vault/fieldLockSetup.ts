import { canonicalJson } from '../core/json.ts';
import type { Json } from '../core/json.ts';
import { untilAborted } from '../core/reusable.ts';
import { rosterOf } from '../sharing/roster.ts';
import type { Editor } from '../sync/docs.ts';
import { live } from '../sync/registers.ts';
import { fieldLock, isLocking } from './fieldLock.ts';
import {
  createFieldLock,
  locksOf,
  LocksError,
  newLocks,
  openKeys,
  withPassphrase,
} from './fieldLockKeys.ts';
import type { FieldKeys, Secret } from './fieldLockKeys.ts';
import type { LocksConfig, VaultDoc } from './formats.ts';
import type { OpenVault } from './open.ts';
import { noAccess, timestamp } from './ops/record.ts';
import { filesWithSecrets } from './seal.ts';

/** What somebody has chosen, and has on paper. */
export interface NewSecrets {
  passphrase: string;
  code: string;
}

export type LockStep = 'on' | 'off' | 'passphrase' | 'key';

function vaultDocOf(v: OpenVault): string {
  const [file] = v.model.items('vaultdoc');
  if (v.role === 'partial' || !file?.capabilities.canEdit) {
    throw noAccess('only full members have the key');
  }
  return file.id;
}

const present = (v: OpenVault): LocksConfig => {
  const config = locksOf(v.model.vault.peek());
  if (!config) throw new Error('there are no locked fields');
  return config;
};

const isSame = (a: LocksConfig | null, b: LocksConfig | null) =>
  canonicalJson(a) === canonicalJson(b);

/**
 * One register holds all of it, so the last to write would undo what another has done meanwhile,
 * and with it perhaps the only copy of a key. Hence first what Drive has now.
 */
async function change(
  v: OpenVault,
  step: LockStep,
  make: (before: LocksConfig | null) => Promise<LocksConfig>,
  also: (e: Editor, next: LocksConfig) => void = () => {},
): Promise<LocksConfig> {
  const fileId = vaultDocOf(v);
  await v.feed.ingest([fileId]);
  const before = locksOf(v.model.vault.peek());
  const next = await make(before);
  await v.docs.edit<VaultDoc>({ fileId }, (e, current) => {
    if (!isSame(locksOf(current ?? null), before)) throw new LocksError('overtaken');
    e.set(['locks'], next as unknown as Json);
    also(e, next);
  });
  v.log({ type: 'vault.lock', data: { step } });
  return next;
}

/** So that it is known who has to be locked out when they leave. */
async function noteUnlocked(v: OpenVault, kid: string): Promise<void> {
  if (v.model.vault.peek()?.unlocked?.[v.me]?.v === kid) return;
  await v.docs.edit({ fileId: vaultDocOf(v) }, (e) => e.set(['unlocked', v.me], kid));
}

/** What is sealed with a key that somebody else's then replaces could never be read again. */
async function useOnceConfirmed(v: OpenVault, keys: FieldKeys, signal: AbortSignal): Promise<void> {
  const fileId = vaultDocOf(v);
  const waiting = await v.app.cache.outbox(v.id);
  const isUnconfirmed = waiting.some(
    ({ fileId: id, patch }) => id === fileId && 'locks' in (patch as object),
  );
  if (isUnconfirmed) await untilAborted(v.docs.settled(fileId), signal);
  signal.throwIfAborted();
  if (locksOf(v.model.vault.peek())?.kid !== keys.kid) throw new LocksError('overtaken');
  fieldLock.value = createFieldLock(v.id, keys);
  await noteUnlocked(v, keys.kid);
}

function markSecrets(v: OpenVault, e: Editor): void {
  const since = timestamp(v);
  for (const id of filesWithSecrets(v)) e.set(['sealing', id], since);
}

/**
 * Resolves with the key in use, which takes about a minute. `sealVault` does the rest. Until then
 * nothing sensitive can be written.
 */
export async function turnOn(
  v: OpenVault,
  secrets: NewSecrets,
  signal: AbortSignal,
  onWritten: () => void = () => {},
): Promise<void> {
  const config = await change(
    v,
    'on',
    (before) => {
      if (before && !before.off) throw new LocksError('overtaken');
      return newLocks(secrets, null, timestamp(v));
    },
    (e) => markSecrets(v, e),
  );
  onWritten();
  await useOnceConfirmed(v, await openKeys(config, secrets), signal);
}

/** With the keys that are still there from the last time. */
export async function turnOnAgain(v: OpenVault): Promise<void> {
  if (fieldLock.peek()?.kid !== present(v).kid) throw new LocksError('wrong');
  await change(
    v,
    'on',
    async () => {
      const { off, ...config } = present(v);
      if (!off) throw new LocksError('overtaken');
      return config;
    },
    (e) => markSecrets(v, e),
  );
}

/** For when somebody who knew the passphrase must not read what comes. */
export async function changeKey(
  v: OpenVault,
  current: Secret,
  secrets: NewSecrets,
  signal: AbortSignal,
  onWritten: () => void = () => {},
): Promise<void> {
  const config = await change(v, 'key', async (before) => {
    if (!before || before.off) throw new LocksError('overtaken');
    const retired = await openKeys(before, current, { extractable: true });
    return newLocks(secrets, retired, timestamp(v), before.previous);
  });
  onWritten();
  await useOnceConfirmed(v, await openKeys(config, secrets), signal);
}

export async function changePassphrase(
  v: OpenVault,
  current: Secret,
  passphrase: string,
): Promise<void> {
  await change(v, 'passphrase', async (before) => {
    if (!before) throw new LocksError('overtaken');
    return withPassphrase(before, current, passphrase);
  });
}

/** The keys stay, because a device without a connection can still send a value sealed with them. */
export async function turnOff(v: OpenVault): Promise<void> {
  if (fieldLock.peek()?.kid !== present(v).kid) throw new LocksError('wrong');
  const marks = Object.keys(live(v.model.vault.peek()?.sealing ?? {}));
  await change(
    v,
    'off',
    async () => ({ ...present(v), off: true }),
    (e) => {
      for (const id of marks) e.del(['sealing', id]);
    },
  );
}

export async function unlock(v: OpenVault, secret: Secret, signal: AbortSignal): Promise<void> {
  await useOnceConfirmed(v, await openKeys(present(v), secret), signal);
}

/** Whether somebody has the key of now who is no full member any more. It reads signals. */
export function isKnownOutside(v: OpenVault): boolean {
  const vault = v.model.vault.value;
  const config = locksOf(vault);
  const roster = rosterOf(v);
  if (!config || !isLocking(vault) || Object.keys(roster).length === 0) return false;
  return Object.entries(live(vault?.unlocked ?? {})).some(
    ([id, { v: kid }]) =>
      kid === config.kid && id !== v.me && !['owner', 'full'].includes(roster[id]?.role ?? ''),
  );
}
