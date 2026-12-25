import { rosterOf } from '../sharing/roster.ts';
import { live } from '../sync/registers.ts';
import { isLocking } from './fieldLock.ts';
import type { LocksConfig, VaultDoc } from './formats.ts';
import type { OpenVault } from './open.ts';

export type LocksProblem =
  /** The passphrase or the code is another one, or what is stored was changed. */
  | 'wrong'
  /** What is stored is not what Deedbox writes. */
  | 'damaged'
  /** Somebody else has changed them at the same time, and theirs count. */
  | 'overtaken';

export class LocksError extends Error {
  override name = 'LocksError';
  problem: LocksProblem;

  constructor(problem: LocksProblem) {
    super(problem);
    this.problem = problem;
  }
}

/** Null when the household never had locked fields. */
export function locksOf(vault: Pick<VaultDoc, 'locks'> | null): LocksConfig | null {
  const register = vault?.locks;
  if (!register?.v || register.del) return null;
  return register.v;
}

/** Whether somebody has the key of now who is no full member any more. It reads signals. */
export function isKnownOutside(v: OpenVault): boolean {
  const vault = v.model.vault.value;
  const config = locksOf(vault);
  const roster = rosterOf(v);
  if (!config || !isLocking(vault) || Object.keys(roster).length === 0) return false;
  return Object.entries(live(vault?.unlocked ?? {})).some(
    ([id, { v: kid }]) =>
      kid === config.kid && id !== v.me && !['owner', 'full'].includes(roster[id]?.role ?? ''),
  );
}
