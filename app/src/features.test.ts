import { describe, expect, it } from 'vitest';
import type { App } from './app.ts';
import type { Feature, PanelDef } from './feature.ts';
import { actionsFor, collectFeatures, features, panelsFor, startFeatures } from './features.ts';
import type { OpenVault } from './vault/open.ts';

const load = async () => ({ default: () => null });
const title = () => 'Title';
const at = (id: string, f: Omit<Feature, 'id'>) => ({
  [`./features/${id}/feature.ts`]: { id, ...f },
});
const banner = (id: string, order: number): PanelDef => ({
  slot: 'banner',
  id,
  order,
  title,
  load,
});

it('the features of this build fit together', () => {
  // The import would have thrown. A folder without a default export would show here.
  expect(features.every((feature) => feature.id)).toBe(true);
});

describe('collectFeatures', () => {
  it('orders by ID', () => {
    const all = collectFeatures({ ...at('files', {}), ...at('activity', {}) });
    expect(all.map((f) => f.id)).toEqual(['activity', 'files']);
  });

  it('refuses an ID that is not the folder name', () => {
    expect(() => collectFeatures({ './features/files/feature.ts': { id: 'inbox' } })).toThrow(
      'calls itself inbox',
    );
  });

  it('refuses two paths that match the same address', () => {
    const route = (path: string) => ({ routes: [{ path, title, load }] });
    expect(() =>
      collectFeatures({ ...at('a', route('/p/:id')), ...at('b', route('/p/:pageId')) }),
    ).toThrow('path /p/:');
    expect(() =>
      collectFeatures({ ...at('a', route('/inbox')), ...at('b', route('/inbox/:id')) }),
    ).not.toThrow();
  });

  const run = async () => {};
  it.each<[string, Omit<Feature, 'id'>]>([
    ['job grants', { jobs: [{ id: 'grants', on: ['open'], run }] }],
    ['command new', { commands: [{ id: 'new', title, run }] }],
    ['navigation entry home', { nav: [{ id: 'home', title, icon: 'home', href: '/', order: 1 }] }],
    ['panel banner/x', { panels: [banner('x', 1)] }],
    [
      'action account/x',
      { actions: [{ target: 'account', id: 'x', order: 1, title, icon: 'lock', run }] },
    ],
    ['activity type page.create', { activity: { 'page.create': title } }],
  ])('refuses a second %s', (what, f) => {
    expect(() => collectFeatures({ ...at('a', f), ...at('b', f) })).toThrow(what);
  });
});

it('panelsFor filters by slot and condition and sorts by order, then ID', () => {
  const vault = {} as OpenVault;
  const from: Feature[] = [
    {
      id: 'a',
      panels: [banner('z', 100), { ...banner('hidden', 1), when: () => false }],
    },
    {
      id: 'b',
      panels: [
        banner('late', 200),
        {
          ...banner('b', 100),
          when: (p: { vault: OpenVault | null }) => p.vault === vault,
        },
        { slot: 'home.tab', id: 'other', order: 0, title, load },
      ],
    },
  ];
  expect(panelsFor('banner', { vault }, from).map((p) => p.id)).toEqual(['b', 'z', 'late']);
  expect(panelsFor('banner', { vault: null }, from).map((p) => p.id)).toEqual(['z', 'late']);
});

it('actionsFor does the same for actions', () => {
  const run = () => {};
  const from: Feature[] = [
    {
      id: 'a',
      actions: [
        { target: 'account', id: 'b', order: 2, title, icon: 'lock', run },
        { target: 'account', id: 'a', order: 1, title, icon: 'lock', run },
        {
          target: 'account',
          id: 'c',
          order: 1,
          title,
          icon: 'lock',
          run,
          when: (p) => p.vault !== null,
        },
        { target: 'page', id: 'p', order: 1, title, icon: 'lock', run },
      ],
    },
  ];
  expect(actionsFor('account', { vault: null }, from).map((a) => a.id)).toEqual(['a', 'b']);
});

it('startFeatures starts each feature with the app and stops them in reverse', () => {
  const app = {} as App;
  const log: string[] = [];
  const feature = (id: string): Feature => ({
    id,
    start: (given) => {
      log.push(`start ${id} ${given === app}`);
      return () => log.push(`stop ${id}`);
    },
  });
  const stop = startFeatures(app, [feature('a'), { id: 'none' }, feature('b')]);
  expect(log).toEqual(['start a true', 'start b true']);
  stop();
  expect(log.slice(2)).toEqual(['stop b', 'stop a']);
});
