import { canonicalJson } from '../core/json.ts';
import type { Json } from '../core/json.ts';
import { untilAborted } from '../core/reusable.ts';
import type { Editor } from '../sync/docs.ts';
import { live } from '../sync/registers.ts';
import { fieldLock } from './fieldLock.ts';
import { createFieldLock, newLocks, openKeys, withPassphrase } from './fieldLockKeys.ts';
import type { FieldKeys, Secret } from './fieldLockKeys.ts';
import { locksOf, LocksError } from './fieldLockState.ts';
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
  // Whoever has used this key before knows that it counts, and only its passphrase is new. Not so
  // when it was turned on again, which marks the files that have to be sealed.
  const isKnown = v.model.vault.peek()?.unlocked?.[v.me]?.v === keys.kid;
  const isUnconfirmed = (await v.app.cache.outbox(v.id)).some(
    ({ fileId: id, patch }) =>
      id === fileId && 'locks' in (patch as object) && (!isKnown || 'sealing' in (patch as object)),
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
 * nothing sensitive can be written. A household that had locked fields before needs `old`, because
 * records in the trash and devices without a connection can still have values under the old key.
 * After `'lost'` nobody can ever read those.
 */
export async function turnOn(
  v: OpenVault,
  secrets: NewSecrets,
  signal: AbortSignal,
  onWritten: () => void = () => {},
  old: Secret | 'lost' | null = null,
): Promise<void> {
  const config = await change(
    v,
    'on',
    async (before) => {
      const now = timestamp(v);
      if (!before) return newLocks(secrets, null, now);
      if (!before.off || !old) throw new LocksError('overtaken');
      if (old === 'lost') return newLocks(secrets, null, now);
      const retired = await openKeys(before, old, { extractable: true });
      return newLocks(secrets, retired, now, before.previous);
    },
    (e) => markSecrets(v, e),
  );
  onWritten();
  await useOnceConfirmed(v, await openKeys(config, secrets), signal);
}

/** With the keys that are still there from the last time. They rest until Drive has confirmed it. */
export async function turnOnAgain(
  v: OpenVault,
  signal: AbortSignal,
  onWritten: () => void = () => {},
): Promise<void> {
  const lock = fieldLock.peek();
  if (!lock || lock.kid !== present(v).kid) throw new LocksError('wrong');
  fieldLock.value = null;
  try {
    await change(
      v,
      'on',
      async () => {
        const { off, ...config } = present(v);
        if (!off || config.kid !== lock.kid) throw new LocksError('overtaken');
        return config;
      },
      (e) => markSecrets(v, e),
    );
  } catch (error) {
    if (!signal.aborted) fieldLock.value = lock;
    throw error;
  }
  onWritten();
  await untilAborted(v.docs.settled(vaultDocOf(v)), signal);
  signal.throwIfAborted();
  const now = locksOf(v.model.vault.peek());
  if (now?.kid !== lock.kid || now.off) throw new LocksError('overtaken');
  fieldLock.value = lock;
  await noteUnlocked(v, lock.kid);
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

/** Resolves once it is known that the new one counts. `onWritten` tells when it opens the key here. */
export async function changePassphrase(
  v: OpenVault,
  current: Secret,
  passphrase: string,
  signal: AbortSignal,
  onWritten: () => void = () => {},
): Promise<void> {
  const { pass } = await change(v, 'passphrase', async (before) => {
    if (!before) throw new LocksError('overtaken');
    return withPassphrase(before, current, passphrase);
  });
  onWritten();
  await untilAborted(v.docs.settled(vaultDocOf(v)), signal);
  signal.throwIfAborted();
  const vault = v.model.vault.peek();
  const isKept = canonicalJson(locksOf(vault)?.pass ?? null) === canonicalJson(pass);
  // This person may have changed it once more.
  if (!isKept && vault?.locks?.by !== v.me) throw new LocksError('overtaken');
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
