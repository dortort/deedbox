import type { Page } from '@playwright/test';
import type { TestClock } from '@deedbox/app/src/core/testing.ts';
import type { VaultRef } from '@deedbox/app/src/vault/open.ts';
import type { FakeGoogle, FakeUser } from '@deedbox/fake-google';

/** Turned on by a full member on another device, with everything locked already. */
export async function lockAll(
  {
    google,
    load,
    page,
  }: {
    google: FakeGoogle;
    load: <T>(path: string) => Promise<T>;
    page: Page;
  },
  user: FakeUser,
  ref: VaultRef,
  passphrase: string,
  /** Of the company that has the ID water. */
  account?: string,
): Promise<void> {
  const { openApp } = await load<typeof import('@deedbox/app/test/device.ts')>('/test/device.ts');
  const { testClock } =
    await load<typeof import('@deedbox/app/src/core/testing.ts')>('/src/core/testing.ts');
  const { openVault } =
    await load<typeof import('@deedbox/app/src/vault/open.ts')>('/src/vault/open.ts');
  const { newCode } = await load<typeof import('@deedbox/app/src/vault/fieldLockCode.ts')>(
    '/src/vault/fieldLockCode.ts',
  );
  const { turnOn } = await load<typeof import('@deedbox/app/src/vault/fieldLockSetup.ts')>(
    '/src/vault/fieldLockSetup.ts',
  );
  const { sealVault } =
    await load<typeof import('@deedbox/app/src/vault/seal.ts')>('/src/vault/seal.ts');
  const { saveAccount } = await load<
    typeof import('@deedbox/app/src/features/accounts/accounts.ts')
  >('/src/features/accounts/accounts.ts');
  const { reconcileManifests } = await load<typeof import('@deedbox/app/src/sharing/manifests.ts')>(
    '/src/sharing/manifests.ts',
  );
  const clock: TestClock = testClock(await page.evaluate(() => Date.now()));
  const { signal } = new AbortController();
  const v = await openVault(await openApp(google, user, { clock }), ref);
  if (account !== undefined) {
    const input = { name: 'Water', serviceType: '', notes: '', number: account };
    await saveAccount(v, 'water', crypto.randomUUID(), input);
  }
  const state = { isDone: false };
  const work = async () => {
    await turnOn(v, { passphrase, code: await newCode() }, signal);
    await sealVault(v, signal);
    await reconcileManifests(v);
  };
  const working = work().finally(() => (state.isDone = true));
  while (!state.isDone) await clock.advance(20_000);
  await working;
  await v.docs.flush();
  v.feed.stop();
}
