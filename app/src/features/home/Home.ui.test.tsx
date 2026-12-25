import { signal } from '@preact/signals';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { page, userEvent } from 'vitest/browser';
import { expectAccessible, mount } from '../../../test/ui.tsx';
import { AppContext } from '../../app.ts';
import type { App } from '../../app.ts';
import { deferred } from '../../core/testing.ts';
import type { PanelDef, RouteDef, SlotProps } from '../../feature.ts';
import { navigate, route, startRouter } from '../../shell/router.ts';
import type { PrefsDoc } from '../../vault/formats.ts';
import type { OpenVault } from '../../vault/open.ts';
import HomeScreen from './HomeScreen.tsx';

const registered = vi.hoisted(() => ({ panels: [] as PanelDef[], routes: [] as RouteDef[] }));
vi.mock('../../features.ts', () => ({
  features: [registered],
  panelsFor: (slot: keyof SlotProps) =>
    registered.panels.filter((panel) => panel.slot === slot && (panel.when?.({} as never) ?? true)),
}));

const panel = (slot: 'home.tab' | 'home.card', id: string, title: string): PanelDef => ({
  slot,
  id,
  order: 100,
  title: () => title,
  load: async () => ({ default: () => <p>The content of {title}</p> }),
});

const family = { category: 'family', doc: { archived: { v: null } } };

function setup(
  o: {
    role?: OpenVault['role'];
    pages?: object[];
    files?: { id: string; name: string; pageId: string | null }[];
    prefs?: Partial<PrefsDoc>;
    load?: () => Promise<unknown>;
  } = {},
) {
  const prefs = signal<Partial<PrefsDoc> | undefined>(o.prefs);
  const edit = vi.fn(async (change: (e: { set(path: string[], v: true): void }) => void) => {
    change({
      set: ([, key = ''], v) => {
        prefs.value = { ui: { ...prefs.value?.ui, [key]: { v, t: '1', by: 'sam' } } };
      },
    });
  });
  const model = {
    vault: signal(o.role === 'partial' ? null : { name: { v: 'Rivers household' } }),
    pages: signal(new Map((o.pages ?? []).map((one, i) => [String(i), one]))),
    files: signal(
      new Map((o.files ?? []).map(({ id, name, pageId }) => [id, { id, pageId, item: { name } }])),
    ),
    items: () => [],
    item: () => ({ webViewLink: 'https://drive.google.com/drive/folders/v1' }),
    system: () => signal({ vaultName: { v: 'Rivers household' }, members: {} }),
  };
  const vault = { id: 'v1', role: o.role ?? 'owner', model } as unknown as OpenVault;
  const app = {
    vault: signal(vault),
    private: { doc: () => ({ value: prefs, load: o.load ?? (async () => prefs.value), edit }) },
  } as unknown as App;
  function Screen() {
    return <HomeScreen query={route.value.query} />;
  }
  const show = () =>
    mount(
      <AppContext.Provider value={app}>
        <Screen />
      </AppContext.Provider>,
    );
  return { show, edit, prefs };
}

let stopRouter = () => {};
beforeEach(() => {
  history.replaceState(null, '', '#/');
  stopRouter = startRouter([]);
});
afterEach(() => {
  stopRouter();
  registered.panels = [];
  registered.routes = [];
  vi.restoreAllMocks();
});

const start = page.getByRole('region', { name: 'Getting started' });

it('names the household and leads to its folder and categories', async () => {
  setup({ pages: [family, family] }).show();
  await expect
    .element(page.getByRole('heading', { level: 1, name: 'Rivers household' }))
    .toBeVisible();
  await expect
    .element(page.getByRole('link', { name: 'Open the folder in Google Drive' }))
    .toHaveAttribute('href', 'https://drive.google.com/drive/folders/v1');
  const tiles = page.getByRole('region', { name: 'Categories' }).getByRole('link');
  expect(tiles.elements()).toHaveLength(11);
  await expect
    .element(page.getByRole('link', { name: 'Family 2 records' }))
    .toHaveAttribute('href', '#/c/family');
  await expect.element(page.getByRole('link', { name: 'Taxes No records yet' })).toBeVisible();
  await expect.element(start).toBeVisible();
  await expectAccessible();
});

it('moves the focus on when a card goes away because of its button', async () => {
  const leaving = (id: string): PanelDef => {
    const isShown = signal(true);
    const Leave = () => (
      <button type="button" onClick={() => (isShown.value = false)}>
        Close {id}
      </button>
    );
    const load = async () => ({ default: Leave });
    return { ...panel('home.card', id, id), when: () => isShown.value, load };
  };
  registered.panels = [leaving('one'), panel('home.card', 'two', 'two'), leaving('three')];
  setup().show();
  await userEvent.click(page.getByRole('button', { name: 'Close one' }));
  await expect.element(page.getByRole('heading', { name: 'two' })).toHaveFocus();
  await userEvent.click(page.getByRole('button', { name: 'Close three' }));
  await expect.element(page.getByRole('heading', { level: 1 })).toHaveFocus();
});

describe('getting started', () => {
  it('offers an invitation only where a screen for it exists', async () => {
    const { show } = setup();
    show();
    await expect.element(start).toBeVisible();
    await expect.element(page.getByText('Invite someone you trust')).not.toBeInTheDocument();
    registered.routes = [
      { path: '/people', title: () => 'People', load: async () => ({ default: () => null }) },
    ];
    show();
    await expect
      .element(page.getByRole('link', { name: 'Invite' }))
      .toHaveAttribute('href', '#/people');
  });

  it('remembers what the person has done and that they hid the list', async () => {
    const { show, prefs } = setup({ pages: [family] });
    show();
    await expect.element(start.getByText('1 of 4 done')).toBeVisible();
    await userEvent.click(page.getByRole('button', { name: /^Mark as done: Turn on 2-Step/ }));
    await expect.element(start.getByText('2 of 4 done')).toBeVisible();
    await userEvent.click(page.getByRole('button', { name: 'Hide this list' }));
    await expect.element(start).not.toBeInTheDocument();
    expect(Object.keys(prefs.value?.ui ?? {})).toEqual(['home.start.twoStep', 'home.start.hidden']);
  });

  it('waits until it is known whether it was hidden, and shows when that cannot be known', async () => {
    const loading = deferred<undefined>();
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const load = vi.fn(() => loading.promise);
    setup({ load }).show();
    await expect.poll(() => load.mock.calls.length).toBe(1);
    await expect.element(page.getByRole('region', { name: 'Categories' })).toBeVisible();
    await expect.element(start).not.toBeInTheDocument();
    loading.reject(new Error('offline'));
    await expect.element(start).toBeVisible();
  });

  it('ticks off the installation inside the installed app', async () => {
    const real = matchMedia;
    vi.spyOn(globalThis, 'matchMedia').mockImplementation((query) =>
      query.includes('standalone') ? ({ matches: true } as MediaQueryList) : real(query),
    );
    setup().show();
    await expect.element(start.getByText('1 of 4 done')).toBeVisible();
  });
});

describe('the panels of other features', () => {
  it('shows cards, and tabs whose choice is in the address', async () => {
    registered.panels = [
      panel('home.tab', 'files', 'Files'),
      { ...panel('home.tab', 'reminders', 'Reminders'), badge: () => 3 },
      panel('home.card', 'readiness', 'Readiness score'),
    ];
    setup().show();
    const card = page.getByRole('region', { name: 'Readiness score' });
    await expect.element(card.getByText('The content of Readiness score')).toBeVisible();
    await expect.element(page.getByText('The content of Files')).toBeVisible();
    await userEvent.click(page.getByRole('tab', { name: 'Reminders 3' }));
    await expect.element(page.getByText('The content of Reminders')).toBeVisible();
    await expect.element(page.getByText('The content of Files')).not.toBeInTheDocument();
    expect(route.value.query.get('tab')).toBe('reminders');
    await expectAccessible();
    navigate('/?tab=gone');
    await expect.element(page.getByText('The content of Files')).toBeVisible();
  });

  it('has no tabs when no feature has one', async () => {
    setup().show();
    await expect.element(page.getByRole('region', { name: 'Categories' })).toBeVisible();
    await expect.element(page.getByRole('tablist')).not.toBeInTheDocument();
  });
});

describe('for a partial member', () => {
  it('shows only what is shared, without the folder and the first steps', async () => {
    setup({ role: 'partial', pages: [family] }).show();
    const tiles = page.getByRole('region', { name: 'Categories' }).getByRole('link');
    await expect.element(tiles).toHaveAccessibleName('Family 1 record');
    await expect.element(page.getByRole('link', { name: /Google Drive/ })).not.toBeInTheDocument();
    await expect.element(start).not.toBeInTheDocument();
  });

  it('has no tabs of the household', async () => {
    registered.panels = [panel('home.tab', 'files', 'Files')];
    setup({ role: 'partial', pages: [family] }).show();
    await expect.element(page.getByRole('region', { name: 'Categories' })).toBeVisible();
    await expect.element(page.getByRole('tablist')).not.toBeInTheDocument();
  });

  it('leads to the files that were shared without their record', async () => {
    const files = [
      { id: 'policy', name: 'Policy.pdf', pageId: 'secret' },
      { id: 'passport', name: 'Passport.pdf', pageId: '0' },
    ];
    setup({ role: 'partial', files }).show();
    const list = page.getByRole('region', { name: 'Files shared with you' }).getByRole('link');
    await expect.element(list.first()).toHaveAttribute('href', '#/f/passport');
    await expect.element(list.nth(1)).toHaveAccessibleName('Policy.pdf');
    await expect.element(page.getByText(/Nothing is shared/)).not.toBeInTheDocument();
    await expectAccessible();
  });

  it('does not repeat the files of a record that is shared', async () => {
    const files = [{ id: 'passport', name: 'Passport.pdf', pageId: '0' }];
    setup({ role: 'partial', pages: [family], files }).show();
    await expect.element(page.getByRole('link', { name: /Family/ })).toBeVisible();
    await expect.element(page.getByText('Files shared with you')).not.toBeInTheDocument();
  });

  it('says so when nothing is shared', async () => {
    setup({ role: 'partial' }).show();
    await expect.element(page.getByText(/Nothing is shared with you/)).toBeVisible();
    await expectAccessible();
  });
});
