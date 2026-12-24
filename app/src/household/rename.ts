import type { OpenVault } from '../vault/open.ts';

/** In Deedbox and as the name of the folder in Drive. */
export async function renameHousehold(v: OpenVault, name: string): Promise<void> {
  const next = name.trim();
  if (!next) throw new RangeError('a household needs a name');
  const [file] = v.model.items('vaultdoc');
  if (!file) throw new RangeError('the household is not complete yet');
  const before = v.model.vault.peek()?.name.v;
  if (before !== next) {
    await v.docs.edit({ fileId: file.id }, (e) => e.set(['name'], next));
    v.log({ type: 'vault.settings', data: { keys: ['name'] } });
  }
  // Also when only this was missing after an earlier try.
  if (v.model.item(v.id)?.name !== next) {
    await v.feed.ingest([await v.app.drive.update(v.id, { name: next })]);
  }
}
