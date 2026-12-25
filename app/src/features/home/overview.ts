import { registry } from '@deedbox/registry';
import type { Category } from '@deedbox/registry';
import { live } from '../../sync/registers.ts';
import type { AccessDoc, PrefsDoc } from '../../vault/formats.ts';
import type { VaultFile } from '../../vault/model.ts';
import type { OpenVault } from '../../vault/open.ts';
import { seesCategory } from '../../vault/rights.ts';

export interface Tile {
  category: Category;
  /** Records in use. Archived ones do not count. */
  count: number;
}

/** A partial member sees the categories in which something is shared with them. */
export function tilesOf(v: OpenVault): Tile[] {
  const pages = [...v.model.pages.value.values()];
  return registry.categories
    .filter(({ id }) => seesCategory(v, id))
    .map((category) => ({
      category,
      count: pages.filter((page) => page.category === category.id && !page.doc.archived.v).length,
    }));
}

/** Files that were shared one by one, whose record this person cannot open. */
export function singleFiles({ model, role }: OpenVault): VaultFile[] {
  if (role !== 'partial') return [];
  return [...model.files.value.values()]
    .filter(({ pageId }) => pageId === null || !model.pages.value.has(pageId))
    .toSorted((a, b) => a.item.name.localeCompare(b.item.name));
}

export type StepId = 'record' | 'file' | 'twoStep' | 'install' | 'invite';

export interface Step {
  id: StepId;
  done: boolean;
  /** Deedbox cannot find out by itself, so the person says so. */
  manual?: true;
}

/** Below `ui` in the preferences. */
export function prefKey(what: StepId | 'hidden'): string {
  return `home.start.${what}`;
}

/** What is worth doing first. Empty once it is all done, or the person has hidden it. */
export function stepsOf(
  { model, role }: OpenVault,
  prefs: PrefsDoc | undefined,
  o: { canInvite: boolean },
): Step[] {
  const isSet = (what: StepId | 'hidden') => prefs?.ui?.[prefKey(what)]?.v === true;
  if (role === 'partial' || isSet('hidden')) return [];
  const members = live(model.system<AccessDoc>('access').value?.members ?? {});
  const steps: Step[] = [
    { id: 'record', done: model.pages.value.size > 0 },
    { id: 'file', done: model.files.value.size > 0 },
    { id: 'twoStep', done: isSet('twoStep'), manual: true },
    { id: 'install', done: isSet('install'), manual: true },
  ];
  if (o.canInvite) steps.push({ id: 'invite', done: Object.keys(members).length > 1 });
  return steps.every(({ done }) => done) ? [] : steps;
}
