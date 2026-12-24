import type { ActionDef, ActionTargets, Feature, PanelDef, SlotProps } from './feature.ts';

export const features: readonly Feature[] = [];

export function panelsFor<S extends keyof SlotProps>(
  slot: S,
  props: SlotProps[S],
): Extract<PanelDef, { slot: S }>[] {
  throw new Error('not implemented');
}

export function actionsFor<T extends keyof ActionTargets>(
  target: T,
  props: ActionTargets[T],
): Extract<ActionDef, { target: T }>[] {
  throw new Error('not implemented');
}
