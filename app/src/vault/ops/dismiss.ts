import type { Editor } from '../../sync/docs.ts';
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

async function edit(v: OpenVault, change: (e: Editor) => void): Promise<void> {
  const doc = vaultDocOf(v);
  if (!doc?.capabilities.canEdit) throw noAccess('suggestions of the household are read-only');
  await v.docs.edit({ fileId: doc.id }, change);
}

export function dismiss(v: OpenVault, suggestionId: string): Promise<void> {
  return edit(v, (e) => e.set(['dismissed', suggestionId], true));
}

/** Shows a suggestion again that somebody has turned down. */
export function bringBack(v: OpenVault, suggestionId: string): Promise<void> {
  return edit(v, (e) => e.del(['dismissed', suggestionId]));
}
