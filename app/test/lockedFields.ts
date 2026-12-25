import { newCode } from '../src/vault/fieldLockCode.ts';
import { turnOn } from '../src/vault/fieldLockSetup.ts';
import { fieldLock } from '../src/vault/fieldLock.ts';
import type { OpenVault } from '../src/vault/open.ts';
import { sealVault } from '../src/vault/seal.ts';
import type { World } from './world.ts';

/** Turns locked fields on and seals what is stored. As after a reload, this device is then locked. */
export async function lockFields(w: World, v: OpenVault, passphrase: string): Promise<void> {
  const { signal } = new AbortController();
  const work = async () => {
    await turnOn(v, { passphrase, code: await newCode() }, signal);
    await sealVault(v, signal);
  };
  const state = { isDone: false };
  const working = work().finally(() => (state.isDone = true));
  while (!state.isDone) await w.clock.advance(20_000);
  await working;
  fieldLock.value = null;
}
