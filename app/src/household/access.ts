import type { ManifestDoc } from '../vault/formats.ts';
import { findVaults } from '../vault/open.ts';
import type { OpenVault, VaultRef } from '../vault/open.ts';

/**
 * Whether this device no longer has what the role of this person shows them: somebody ended their
 * access or gave them less of it. The owner cannot lose it, only their folder.
 */
export function seemsLost({ id, model, role }: OpenVault): boolean {
  if (role === 'owner') return false;
  if (role === 'full') return model.items('vaultdoc').length === 0;
  return model.item(id) === undefined && model.system<ManifestDoc>('manifest').value === null;
}

/** What Drive still lets this person open. Null when that is nothing. */
export async function accessNow({ app, id }: OpenVault): Promise<VaultRef | null> {
  return (await findVaults(app)).find((ref) => ref.id === id) ?? null;
}
