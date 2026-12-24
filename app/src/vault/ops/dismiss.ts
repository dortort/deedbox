import type { OpenVault } from '../open.ts';
import { noAccess } from './record.ts';

const vaultDocOf = (v: OpenVault) => v.model.items('vaultdoc')[0];

/** Suggestions are turned down for the whole household, so a partial member cannot do it. */
export function canDismiss(v: OpenVault): boolean {
  return vaultDocOf(v)?.capabilities.canEdit ?? false;
}

export function isDismissed(v: OpenVault, suggestionId: string): boolean {
  const register = v.model.vault.value?.dismissed[suggestionId];
  return register !== undefined && !register.del;
}

export async function dismiss(v: OpenVault, suggestionId: string): Promise<void> {
  const doc = vaultDocOf(v);
  if (!doc?.capabilities.canEdit) throw noAccess('suggestions of the household are read-only');
  await v.docs.edit({ fileId: doc.id }, (e) => e.set(['dismissed', suggestionId], true));
}
