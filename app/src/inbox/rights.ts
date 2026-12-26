import type { VaultFile } from '../vault/model.ts';
import type { OpenVault } from '../vault/open.ts';

/** Reading again leads to a review, which only a full member has. */
export const mayRead = (v: OpenVault, { status, can, item }: VaultFile): boolean =>
  v.role !== 'partial' &&
  status === 'filed' &&
  can.canEdit &&
  !item.mimeType.startsWith('text/markdown');
