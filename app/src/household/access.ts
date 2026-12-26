import type { ManifestDoc } from '../vault/formats.ts';
import { findVaults } from '../vault/open.ts';
import type { OpenVault, VaultRef } from '../vault/open.ts';

/** Whether somebody has ended this person's access or given them less of it. */
export function seemsLost({ id, model, role }: OpenVault): boolean {
  if (role === 'owner') return false;
  if (role === 'full') return model.items('vaultdoc').length === 0;
  return model.item(id) === undefined && model.system<ManifestDoc>('manifest').value === null;
}

export async function accessNow({ app, id }: OpenVault): Promise<VaultRef | null> {
  return (await findVaults(app)).find((ref) => ref.id === id) ?? null;
}
