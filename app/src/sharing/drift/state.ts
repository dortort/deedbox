import { computed, signal } from '@preact/signals';
import type { ReadonlySignal, Signal } from '@preact/signals';
import type { Permission } from '../../google/drive.ts';
import type { OpenVault } from '../../vault/open.ts';
import { isDismissed } from '../../vault/ops/dismiss.ts';

export type Finding =
  /** Null when Google does not tell this person who it is. */
  | { kind: 'outside'; id: string; itemId: string; permissionId: string; who: Permission | null }
  | { kind: 'limited'; id: string; itemId: string }
  | { kind: 'missing'; id: string; itemId: string; memberId: string };

interface State {
  found: Signal<Finding[]>;
  shown: ReadonlySignal<Finding[]>;
  /** By item and by who has access, so that Google is asked again only when that has changed. */
  lists: Map<string, Permission[] | null>;
}

const states = new WeakMap<OpenVault, State>();

export function stateOf(v: OpenVault): State {
  let state = states.get(v);
  if (!state) {
    const found = signal<Finding[]>([]);
    const shown = computed(() => found.value.filter(({ id }) => !isDismissed(v, id)));
    state = { found, shown, lists: new Map() };
    states.set(v, state);
  }
  return state;
}

/** What was changed in Google Drive itself and nobody has accepted, as the last check found it. */
export function driftOf(v: OpenVault): ReadonlySignal<Finding[]> {
  return stateOf(v).shown;
}
