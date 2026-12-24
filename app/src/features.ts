import type { App } from './app.ts';
import type { ActionDef, ActionTargets, Feature, PanelDef, SlotProps } from './feature.ts';

function assertUnique(kind: string, keys: string[]): void {
  const twice = keys.find((key, i) => keys.indexOf(key) !== i);
  if (twice !== undefined) throw new Error(`Two features register the ${kind} ${twice}`);
}

/** Two patterns that differ only in the names of their parameters match the same paths. */
const shape = (path: string) => path.replace(/:[^/]+/g, ':');

/** Checks a set of feature modules, keyed by path, and puts it in a stable order. */
export function collectFeatures(modules: Record<string, Feature>): readonly Feature[] {
  const all = Object.entries(modules).map(([path, feature]) => {
    const folder = path.split('/').at(-2);
    if (feature.id !== folder) throw new Error(`The feature in ${path} calls itself ${feature.id}`);
    return feature;
  });
  assertUnique(
    'path',
    all.flatMap((f) => f.routes ?? []).map((route) => shape(route.path)),
  );
  assertUnique(
    'navigation entry',
    all.flatMap((f) => f.nav ?? []).map((entry) => entry.id),
  );
  assertUnique(
    'command',
    all.flatMap((f) => f.commands ?? []).map((command) => command.id),
  );
  assertUnique(
    'job',
    all.flatMap((f) => f.jobs ?? []).map((job) => job.id),
  );
  assertUnique(
    'panel',
    all.flatMap((f) => f.panels ?? []).map((panel) => `${panel.slot}/${panel.id}`),
  );
  assertUnique(
    'action',
    all.flatMap((f) => f.actions ?? []).map((action) => `${action.target}/${action.id}`),
  );
  assertUnique(
    'activity type',
    all.flatMap((f) => Object.keys(f.activity ?? {})),
  );
  return all.toSorted((a, b) => (a.id < b.id ? -1 : 1));
}

export const features: readonly Feature[] = collectFeatures(
  import.meta.glob<Feature>('./features/*/feature.ts', { eager: true, import: 'default' }),
);

function inOrder(a: { order: number; id: string }, b: { order: number; id: string }): number {
  return a.order - b.order || (a.id < b.id ? -1 : 1);
}

export function panelsFor<S extends keyof SlotProps>(
  slot: S,
  props: SlotProps[S],
  from: readonly Feature[] = features,
): Extract<PanelDef, { slot: S }>[] {
  return from
    .flatMap((feature) => feature.panels ?? [])
    .filter((panel): panel is Extract<PanelDef, { slot: S }> => panel.slot === slot)
    .filter((panel) => (panel.when as ((p: SlotProps[S]) => boolean) | undefined)?.(props) ?? true)
    .toSorted(inOrder);
}

export function actionsFor<T extends keyof ActionTargets>(
  target: T,
  props: ActionTargets[T],
  from: readonly Feature[] = features,
): Extract<ActionDef, { target: T }>[] {
  return from
    .flatMap((feature) => feature.actions ?? [])
    .filter((action): action is Extract<ActionDef, { target: T }> => action.target === target)
    .filter(
      (action) => (action.when as ((p: ActionTargets[T]) => boolean) | undefined)?.(props) ?? true,
    )
    .toSorted(inOrder);
}

/** Runs every `start`. The result undoes them, last one first. */
export function startFeatures(app: App, from: readonly Feature[] = features): () => void {
  const undo = from.flatMap((feature) => feature.start?.(app) ?? []);
  return () => {
    for (const stop of undo.toReversed()) stop();
  };
}
