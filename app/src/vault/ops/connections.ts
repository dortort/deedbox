import type { OpenVault } from '../open.ts';

export function connect(
  v: OpenVault,
  a: string,
  b: string,
  o?: { auto?: boolean; label?: string },
): Promise<void> {
  throw new Error('not implemented');
}

export function disconnect(v: OpenVault, a: string, b: string): Promise<void> {
  throw new Error('not implemented');
}
