import type { OpenVault } from './open.ts';

export function openContent(v: OpenVault, fileId: string, signal?: AbortSignal): Promise<Blob> {
  throw new Error('not implemented');
}
