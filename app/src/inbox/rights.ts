import type { VaultFile } from '../vault/model.ts';
import type { OpenVault } from '../vault/open.ts';

/**
 * Whether this person may have a filed document read again, once there is a connection. That leads
 * to a review, which only a full member has.
 */
export const mayRead = (v: OpenVault, { status, can, item }: VaultFile): boolean =>
  v.role !== 'partial' &&
  status === 'filed' &&
  can.canEdit &&
  !item.mimeType.startsWith('text/markdown');
