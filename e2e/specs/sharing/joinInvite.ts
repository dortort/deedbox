import { expect } from '@playwright/test';
import type { Locator, Page } from '@playwright/test';
import type { Member } from '@deedbox/app/src/vault/formats.ts';
import type { VaultRef } from '@deedbox/app/src/vault/open.ts';
import type { FakeGoogle, FakeUser } from '@deedbox/fake-google';

type Load = <T>(path: string) => Promise<T>;

/** What an invitation does, by the app's own code. Returns the path that the link leads to. */
export async function invite(
  o: { google: FakeGoogle; load: Load; now: number },
  ref: VaultRef,
  owner: FakeUser,
  user: FakeUser,
  what: Pick<Member, 'role' | 'scope'>,
): Promise<string> {
  const { openApp } = await o.load<typeof import('@deedbox/app/test/device.ts')>('/test/device.ts');
  const { testClock } =
    await o.load<typeof import('@deedbox/app/src/core/testing.ts')>('/src/core/testing.ts');
  const { openVault } =
    await o.load<typeof import('@deedbox/app/src/vault/open.ts')>('/src/vault/open.ts');
  const { putMember, rosterOf } =
    await o.load<typeof import('@deedbox/app/src/sharing/roster.ts')>('/src/sharing/roster.ts');
  const { createManifest, invitationPath } = await o.load<
    typeof import('@deedbox/app/src/sharing/manifests.ts')
  >('/src/sharing/manifests.ts');

  const app = await openApp(o.google, owner, { clock: testClock(o.now) });
  const v = await openVault(app, ref);
  const id = user.permissionId;
  await putMember(v, id, { ...what, email: user.email, name: user.email });
  const member = rosterOf(v)[id];
  if (!member) throw new Error('not in the roster');
  const manifestId = await createManifest(v, id, member);
  await putMember(v, id, { manifestId });
  const folders = what.scope.map((one) => v.model.pages.peek().get(one.id)?.folderId ?? '');
  for (const itemId of what.role === 'full' ? [ref.id] : folders) {
    const share = {
      type: 'user',
      role: 'writer',
      emailAddress: user.email,
      notify: false,
    } as const;
    await app.drive.permissions.create(itemId, share);
  }
  await v.docs.flush();
  v.feed.stop();
  return invitationPath(manifestId, user.email);
}

/** Google's file picker, in which these are ticked. */
export async function pick(
  page: Page,
  open: Locator,
  which: (name: string) => boolean = () => true,
): Promise<string[]> {
  await open.click();
  const picker = page.frameLocator('iframe[src*="docs.google.com"]');
  await expect(picker.getByRole('checkbox').first()).toBeVisible();
  const names: string[] = [];
  for (const label of await picker.locator('label').all()) {
    const name = (await label.innerText()).trim();
    names.push(name);
    if (which(name)) await label.getByRole('checkbox').check();
  }
  await picker.getByRole('button', { name: 'Select' }).click();
  await expect(page.locator('iframe[src*="docs.google.com"]')).toHaveCount(0);
  return names;
}
