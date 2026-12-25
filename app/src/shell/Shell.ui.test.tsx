import { signal } from '@preact/signals';
import { render } from 'preact';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { page, userEvent } from 'vitest/browser';
import { expectAccessible, mount } from '../../test/ui.tsx';
import { AppContext } from '../app.ts';
import type { App } from '../app.ts';
import { readConfig } from '../config.ts';
import { AccountMismatch, SignInError } from '../core/errors.ts';
import type { ActionDef, NavEntry, PanelDef, RouteDef } from '../feature.ts';
import type { Account, AuthState } from '../google/auth.ts';
import type { JobState } from '../jobs/runner.ts';
import type { OpenVault, VaultRef } from '../vault/open.ts';
import { loadGoogle } from './google.ts';
import type { Households, Phase } from './households.ts';
import { navigate, startRouter } from './router.ts';
import { Shell } from './Shell.tsx';
import { SignedIn } from './SignedIn.tsx';
import { SignIn } from './SignIn.tsx';

const registered = vi.hoisted(() => ({
  routes: [] as RouteDef[],
  nav: [] as NavEntry[],
  actions: [] as ActionDef[],
  panels: [] as PanelDef[],
}));
vi.mock('../features.ts', () => ({
  features: [registered],
  panelsFor: () => registered.panels,
  actionsFor: () => registered.actions,
}));

const ann: Account = {
  memberId: 'ann',
  email: 'ann@example.com',
  name: 'Ann Stone',
  photoUrl: null,
};
const HOUR = 3_600_000;
const active = (expiresAt = HOUR): AuthState => ({ status: 'active', account: ann, expiresAt });
const expired: AuthState = { status: 'expired', account: ann };
const stone: VaultRef = { id: 'v1', name: 'Stone', driveId: null, role: 'owner' };
const reed: VaultRef = { id: 'v2', name: 'Reed', driveId: null, role: 'partial' };

function fakeVault(role: OpenVault['role'] = 'owner'): OpenVault {
  const model = {
    vault: signal(role === 'partial' ? null : { name: { v: 'Stone household' } }),
    item: () => ({ webViewLink: 'https://drive.google.com/drive/folders/v1' }),
    system: () => signal({ vaultName: { v: 'Shared household' } }),
  };
  return { id: 'v1', role, model } as unknown as OpenVault;
}

function setup(o: { auth?: AuthState; phase?: Phase; vault?: OpenVault; drive?: boolean } = {}) {
  const state = signal<AuthState>(o.auth ?? active());
  const jobState = signal<Record<string, JobState>>({});
  const request = vi.fn(async () => {});
  const wake: (() => void)[] = [];
  const auth = {
    state,
    signIn: vi.fn<() => Promise<Account>>(async () => ann),
    renew: vi.fn<() => Promise<void>>(async () => {}),
  };
  const app = {
    config: readConfig(o.drive ? { VITE_DRIVE_SCOPE: 'drive' } : {}),
    auth,
    drive: { about: async () => ({ canCreateDrives: false }) },
    vault: signal(o.vault ?? null),
    jobs: signal({ state: jobState, request }),
    clock: {
      now: () => 0,
      sleep: (ms: number) =>
        new Promise<void>((resolve) => (ms <= 0 ? resolve() : wake.push(resolve))),
    },
  } as unknown as App;
  const phase = signal<Phase>(o.phase ?? { kind: o.vault ? 'open' : 'closed' });
  const households = {
    phase,
    open: vi.fn(async () => {}),
    create: vi.fn<(name: string) => Promise<void>>(async () => {}),
    startCreating: vi.fn(async () => {}),
    choose: vi.fn(async () => {}),
    retry: vi.fn(async () => {}),
    unsaved: vi.fn(async () => 0),
    signOut: vi.fn(async () => {}),
    stop: vi.fn(),
  } satisfies Households;
  const show = (after?: string) => {
    stopRouter = startRouter(registered.routes);
    return mount(
      <Shell app={app} households={households} {...(after && { after })} />,
      document.body.appendChild(document.createElement('div')),
    );
  };
  return { app, auth, state, phase, households, jobState, request, wake, show };
}

let stopRouter = () => {};
beforeEach(async () => {
  history.replaceState(null, '', '#/');
  await loadGoogle(async () => {});
  vi.spyOn(console, 'warn').mockImplementation(() => {});
});
afterEach(async () => {
  stopRouter();
  registered.routes = [];
  registered.nav = [];
  registered.actions = [];
  registered.panels = [];
  vi.restoreAllMocks();
  await page.viewport(1024, 768);
});

const button = (name: string) => page.getByRole('button', { name, exact: true });
const heading = (name: string) => page.getByRole('heading', { level: 1, name });

describe('sign in', () => {
  it('says what Google will ask, on the screen with the button', async () => {
    const { auth, show } = setup({ auth: { status: 'signed-out' } });
    show();
    await expect.element(heading('Your household’s records, in your own Drive')).toBeVisible();
    await expect.element(page.getByText(/you pick for it/)).toBeVisible();
    await expect
      .element(page.getByRole('link', { name: 'What Deedbox does with your data' }))
      .toHaveAttribute('href', '/privacy/');
    expect(document.title).toBe('Your household’s records, in your own Drive · Deedbox');
    await expectAccessible();
    await userEvent.click(button('Continue with Google'));
    expect(auth.signIn).toHaveBeenCalledOnce();
  });

  it('has a privacy link that is no wider than its words', async () => {
    setup({ auth: { status: 'signed-out' } }).show();
    const link = page.getByRole('link', { name: 'What Deedbox does with your data' });
    await expect.element(link).toBeVisible();
    const words = document.createRange();
    words.selectNodeContents(link.element());
    const widthOf = (box: Range | Element) => Math.round(box.getBoundingClientRect().width);
    expect(widthOf(link.element())).toBe(widthOf(words));
  });

  it('says so when the copy can see the whole Drive', async () => {
    setup({ auth: { status: 'signed-out' }, drive: true }).show();
    await expect.element(page.getByText(/all files in your Google Drive/)).toBeVisible();
    await expect.element(page.getByText(/files you pick for it/)).not.toBeInTheDocument();
  });

  it('asks Google inside the click itself, or the browser blocks the window', () => {
    const { auth, show } = setup({ auth: { status: 'signed-out' } });
    show();
    (button('Continue with Google').element() as HTMLElement).click();
    expect(auth.signIn).toHaveBeenCalledOnce();
  });

  it('explains a blocked window and lets the person try again', async () => {
    const { auth, show } = setup({ auth: { status: 'signed-out' } });
    auth.signIn.mockRejectedValueOnce(new SignInError('popup-blocked'));
    show();
    await userEvent.click(button('Continue with Google'));
    await expect.element(page.getByRole('alert')).toMatchTextContent(/blocked the Google window/);
    await userEvent.click(button('Continue with Google'));
    await expect.element(page.getByRole('alert')).not.toBeInTheDocument();
  });

  it('cannot start before Google’s library is there', async () => {
    await loadGoogle(() => Promise.reject(new Error('offline')));
    const { auth, show } = setup({ auth: { status: 'signed-out' } });
    show();
    await expect.element(page.getByText(/cannot reach Google/)).toBeVisible();
    await expect.element(button('Continue with Google')).toBeDisabled();
    expect(auth.signIn).not.toHaveBeenCalled();
  });

  it('greets the person who was here when nothing is cached', async () => {
    const { auth, show } = setup({ auth: expired, phase: { kind: 'looking' } });
    auth.renew.mockRejectedValueOnce(new AccountMismatch());
    show();
    await expect.element(heading('Welcome back, Ann Stone')).toBeVisible();
    await userEvent.click(button('Reconnect'));
    await expect.element(page.getByRole('alert')).toMatchTextContent(/open for ann@example.com/);
    await userEvent.click(button('Use another account'));
    expect(auth.signIn).toHaveBeenCalledOnce();
  });

  it('says what a link is for, and suggests the address it was sent to', async () => {
    const { auth, app } = setup({ auth: { status: 'signed-out' } });
    const invited = { title: 'Join a household', intro: 'Two steps.', email: 'bo@example.com' };
    mount(
      <AppContext.Provider value={app}>
        <SignIn account={null} invited={invited} />
      </AppContext.Provider>,
    );
    await expect.element(heading('Join a household')).toBeVisible();
    await expect.element(page.getByText('Two steps.')).toBeVisible();
    await expect.element(page.getByText('Google will ask you to let Deedbox:')).toBeVisible();
    await userEvent.click(button('Continue with Google'));
    expect(auth.signIn).toHaveBeenCalledWith('bo@example.com');
  });
});

describe('before a household is open', () => {
  it('creates one with a name made from the person’s own, and goes home', async () => {
    const { households, show } = setup({ phase: { kind: 'create', vaults: [] } });
    show();
    await expect.element(heading('Create your household')).toBeVisible();
    const name = page.getByLabelText('Household name');
    await expect.element(name).toHaveValue('Stone household');
    await expectAccessible();
    await userEvent.clear(name);
    await userEvent.click(button('Create household'));
    await expect
      .element(name)
      .toHaveAccessibleDescription(expect.stringContaining('Give your household a name'));
    expect(households.create).not.toHaveBeenCalled();

    households.create.mockRejectedValueOnce(new Error('offline'));
    await userEvent.fill(name, '  The Stones ');
    await userEvent.keyboard('{Enter}');
    await expect.element(page.getByText(/could not be created/)).toBeVisible();
    await userEvent.click(button('Create household'));
    expect(households.create.mock.calls).toEqual([['The Stones'], ['The Stones']]);
  });

  it('lists several with the role in each', async () => {
    const { households, phase, show } = setup({ phase: { kind: 'opening' } });
    show();
    await expect.element(page.getByText(/Opening your household/)).toBeVisible();
    phase.value = { kind: 'choose', vaults: [stone, reed] };
    await expect.element(heading('Choose a household')).toBeVisible();
    await expectAccessible();
    await userEvent.click(page.getByRole('button', { name: 'Reed Partial access' }));
    expect(households.open).toHaveBeenCalledWith(reed);
    await userEvent.click(button('Create a new household'));
    expect(households.startCreating).toHaveBeenCalledOnce();
  });

  it('household not found: look again, open another or change account', async () => {
    const { households, show } = setup({
      phase: { kind: 'missing', name: 'Old', vaults: [stone] },
    });
    show();
    await expect.element(heading('Household not found')).toBeVisible();
    await expect.element(page.getByText(/no longer open “Old”/)).toBeVisible();
    await expectAccessible();
    await userEvent.click(button('Look again'));
    expect(households.retry).toHaveBeenCalledOnce();
    await userEvent.click(button('Use another account'));
    expect(households.signOut).toHaveBeenCalledOnce();
  });

  it('a household that cannot be opened offers another try', async () => {
    const { households, show } = setup({ phase: { kind: 'failed', offline: true } });
    show();
    await expect.element(page.getByText(/You are offline/)).toBeVisible();
    await userEvent.click(button('Try again'));
    expect(households.retry).toHaveBeenCalledOnce();
  });

  it('shows the banners of features, but not before the sign-in', async () => {
    registered.panels = [
      {
        slot: 'banner',
        id: 'test',
        order: 100,
        title: () => 'Test',
        load: async () => ({ default: ({ vault }) => <p>{vault ? 'Open' : 'None open'}</p> }),
      },
    ];
    const { state, show } = setup({
      auth: { status: 'signed-out' },
      phase: { kind: 'choose', vaults: [stone] },
    });
    show();
    await expect.element(heading('Your household’s records, in your own Drive')).toBeVisible();
    await expect.element(page.getByText('None open')).not.toBeInTheDocument();
    state.value = active();
    await expect.element(page.getByText('None open')).toBeVisible();
  });
});

function register() {
  const screen = (path: string, name: string, needs?: 'full' | 'none'): RouteDef => ({
    path,
    title: () => name,
    load: async () => ({
      default: ({ params }) => (
        <h1>
          {name} {params.id}
        </h1>
      ),
    }),
    ...(needs && { needs }),
  });
  registered.routes = [
    screen('/', 'Home'),
    screen('/add', 'Add'),
    screen('/inbox', 'Inbox', 'full'),
    screen('/p/:id', 'Record'),
    screen('/join/:id', 'Join', 'none'),
  ];
  registered.nav = [
    {
      id: 'inbox',
      title: () => 'Inbox',
      icon: 'inbox',
      href: '/inbox',
      order: 200,
      badge: () => 3,
    },
    { id: 'home', title: () => 'Home', icon: 'home', href: '/', order: 100 },
    { id: 'add', title: () => 'Add', icon: 'add', href: '/add', order: 300 },
    { id: 'never', title: () => 'Never', icon: 'add', href: '/n', order: 1, when: () => false },
  ];
}

function registerSettings() {
  register();
  const load = async () => ({
    default: () => (
      <SignedIn>
        <h1>Settings</h1>
      </SignedIn>
    ),
  });
  registered.routes.push({ path: '/settings', title: () => 'Settings', needs: 'none', load });
  navigate('/settings');
}

describe('the frame', () => {
  it('orders the navigation, marks the current entry and moves the focus to each new heading', async () => {
    register();
    setup({ vault: fakeVault() }).show();
    await expect.element(heading('Home')).toBeVisible();
    expect(document.activeElement).toBe(document.body);
    const rail = page.getByRole('navigation', { name: 'Main' });
    expect(
      rail
        .getByRole('link')
        .elements()
        .map((a) => a.textContent),
    ).toEqual(['Home', 'Inbox3', 'Add']);
    await expect
      .element(rail.getByRole('link', { name: 'Home' }))
      .toHaveAttribute('aria-current', 'page');
    await expectAccessible();

    await userEvent.click(rail.getByRole('link', { name: /^Inbox/ }));
    await expect.element(heading('Inbox')).toHaveFocus();
    expect(document.title).toBe('Inbox · Deedbox');
    navigate('/p/7');
    await expect.element(heading('Record 7')).toHaveFocus();
    navigate('/p/7?tab=files');
    (rail.getByRole('link', { name: 'Add' }).element() as HTMLElement).focus();
    navigate('/p/7?tab=notes');
    await expect.element(rail.getByRole('link', { name: 'Add' })).toHaveFocus();
  });

  it('the first screen takes the focus from what was shown before it', async () => {
    register();
    setup({ vault: fakeVault() }).show('locked');
    await expect.element(heading('Home')).toHaveFocus();
  });

  it('a screen that comes back when the household opens keeps the focus', async () => {
    register();
    const Settings = () => <h1>Settings</h1>;
    const load = async () => ({ default: Settings });
    registered.routes.push({ path: '/settings', title: () => 'Settings', needs: 'none', load });
    navigate('/settings');
    const { app, show } = setup();
    show('locked');
    await expect.element(heading('Settings')).toHaveFocus();
    const before = heading('Settings').element();
    app.vault.value = fakeVault();
    await expect.poll(() => heading('Settings').element()).not.toBe(before);
    await expect.element(heading('Settings')).toHaveFocus();
  });

  it('a screen that began with a sign-in takes the focus when the household opens', async () => {
    registerSettings();
    const { app, phase, show } = setup({ auth: expired, phase: { kind: 'looking' } });
    show('locked');
    await expect.element(heading('Welcome back, Ann Stone')).toHaveFocus();
    phase.value = { kind: 'opening' };
    await expect.element(page.getByText('Opening your household')).toBeVisible();
    app.vault.value = fakeVault();
    await expect.element(heading('Settings')).toHaveFocus();
  });

  it.each<[string, AuthState, Phase]>([
    ['there is no household yet', { status: 'signed-out' }, { kind: 'create', vaults: [] }],
    ['there are several to choose from', expired, { kind: 'choose', vaults: [stone, reed] }],
  ])('a screen that began with a sign-in takes the focus when %s', async (_, auth, next) => {
    registerSettings();
    const { phase, show, state } = setup({ auth, phase: { kind: 'looking' } });
    show();
    const connect = page.getByRole('button', { name: /^(Reconnect|Continue with Google)$/ });
    await userEvent.click(connect);
    state.value = active();
    await expect.element(page.getByText('Opening your household')).toBeVisible();
    phase.value = next;
    await expect.element(heading('Settings')).toHaveFocus();
  });

  it('a screen that nobody has touched yet leaves the focus where it is', async () => {
    registerSettings();
    const { phase, show } = setup({ phase: { kind: 'looking' } });
    show();
    await expect.element(page.getByText('Opening your household')).toBeVisible();
    phase.value = { kind: 'choose', vaults: [stone, reed] };
    await expect.element(heading('Settings')).toBeVisible();
    expect(document.activeElement).toBe(document.body);
  });

  it('the first stop of the keyboard jumps to the content', async () => {
    register();
    setup({ vault: fakeVault() }).show();
    await expect.element(heading('Home')).toBeVisible();
    await userEvent.tab();
    const skip = page.getByRole('link', { name: 'Skip to content' });
    await expect.element(skip).toHaveFocus();
    await userEvent.keyboard('{Enter}');
    await expect.element(page.getByRole('main')).toHaveFocus();
    expect(location.hash).toBe('#/');
  });

  it('a partial member sees neither the entry nor the screen that needs full access', async () => {
    register();
    setup({ vault: fakeVault('partial') }).show();
    await expect.element(heading('Home')).toBeVisible();
    await expect.element(page.getByText(/Shared household/)).toBeVisible();
    await expect.element(page.getByRole('link', { name: 'Inbox' })).not.toBeInTheDocument();
    navigate('/inbox');
    await expect.element(heading('Not shared with you')).toHaveFocus();
    await expectAccessible();
  });

  it('an unknown address says so and leads home', async () => {
    register();
    setup({ vault: fakeVault() }).show();
    navigate('/nowhere');
    await expect.element(heading('Page not found')).toBeVisible();
    await userEvent.click(page.getByRole('link', { name: 'Go to Home' }));
    await expect.element(heading('Home')).toBeVisible();
  });

  it('a route that needs nothing shows without sign-in', async () => {
    register();
    history.replaceState(null, '', '#/join/m1');
    setup({ auth: { status: 'signed-out' } }).show();
    await expect.element(heading('Join m1')).toBeVisible();
  });

  it('a screen about the person asks for the sign-in and waits for a household that opens', async () => {
    registered.routes = [
      {
        path: '/settings',
        title: () => 'Settings',
        needs: 'none',
        load: async () => ({
          default: () => (
            <SignedIn>
              <h1>Settings</h1>
            </SignedIn>
          ),
        }),
      },
    ];
    history.replaceState(null, '', '#/settings');
    const { state, phase, show } = setup({ auth: { status: 'signed-out' } });
    show();
    await expect.element(button('Continue with Google')).toBeVisible();
    phase.value = { kind: 'looking' };
    state.value = expired;
    await expect.element(heading('Welcome back, Ann Stone')).toBeVisible();
    state.value = active();
    await expect.element(page.getByText('Opening your household')).toBeVisible();
    await expect.element(heading('Settings')).not.toBeInTheDocument();
    phase.value = { kind: 'create', vaults: [] };
    await expect.element(heading('Settings')).toBeVisible();
  });

  it('on a phone keeps four places in the bar and the rest, with the account, under More', async () => {
    register();
    const run = vi.fn();
    registered.actions = [
      {
        target: 'account',
        id: 'switch',
        order: 1,
        title: () => 'Switch household',
        icon: 'switch',
        run,
      },
    ];
    await page.viewport(360, 740);
    setup({ vault: fakeVault() }).show();
    const bar = page.getByRole('navigation', { name: 'Main' });
    await expect.element(bar).toBeVisible();
    expect(
      bar
        .getByRole('link')
        .elements()
        .map((a) => a.textContent),
    ).toEqual(['Home', 'Add']);
    expect(document.documentElement.scrollWidth).toBe(360);
    await userEvent.click(button('More'));
    expect(
      page
        .getByRole('menuitem')
        .elements()
        .map((item) => item.textContent),
    ).toEqual(['Inbox3', 'Switch household', 'Sign out']);
    await expectAccessible();
    await userEvent.click(page.getByRole('menuitem', { name: 'Switch household' }));
    expect(run).toHaveBeenCalledOnce();
    await userEvent.click(button('More'));
    await userEvent.click(page.getByRole('menuitem', { name: 'Inbox 3' }));
    await expect.element(heading('Inbox')).toHaveFocus();
  });

  it('signs out at once, or asks first when something would be lost', async () => {
    const { households, show } = setup({ vault: fakeVault() });
    show();
    const signOut = async () => {
      await userEvent.click(button('Ann Stone ann@example.com'));
      await userEvent.click(page.getByRole('menuitem', { name: 'Sign out' }));
    };
    await signOut();
    await expect.poll(() => households.signOut.mock.calls.length).toBe(1);

    households.unsaved.mockResolvedValue(2);
    await signOut();
    await expect.element(page.getByText(/2 changes have not reached/)).toBeVisible();
    await userEvent.click(button('Cancel'));
    expect(households.signOut).toHaveBeenCalledTimes(1);
    await signOut();
    await userEvent.click(button('Sign out and discard'));
    await expect.poll(() => households.signOut.mock.calls.length).toBe(2);
  });
});

describe('banners', () => {
  it('offers to keep working shortly before the session ends', async () => {
    const { auth, wake, show } = setup({ vault: fakeVault() });
    show();
    await expect.element(heading('Page not found')).toBeVisible();
    await expect.element(button('Keep working')).not.toBeInTheDocument();
    await expect.poll(() => wake.length).toBe(1);
    wake[0]?.();
    await userEvent.click(button('Keep working'));
    expect(auth.renew).toHaveBeenCalledOnce();
  });

  it('reconnects after the end, and explains the wrong account', async () => {
    const { auth, state, show } = setup({ vault: fakeVault(), auth: expired });
    show();
    auth.renew.mockRejectedValueOnce(new AccountMismatch());
    await expect.element(page.getByText(/You can keep reading/)).toBeVisible();
    await expectAccessible();
    await userEvent.click(button('Reconnect'));
    await expect.element(page.getByRole('alert')).toMatchTextContent(/open for ann@example.com/);
    state.value = active();
    await expect.element(button('Reconnect')).not.toBeInTheDocument();
  });

  it('shows failed jobs, but not while there is no session', async () => {
    const { jobState, request, state, show } = setup({ vault: fakeVault() });
    show();
    jobState.value = {
      grants: { status: 'failed', lastRun: null, error: 'x' },
      score: { status: 'idle', lastRun: null },
    };
    await userEvent.click(button('Try again'));
    expect(request.mock.calls).toEqual([['grants']]);
    state.value = expired;
    await expect.element(page.getByText(/background work/)).not.toBeInTheDocument();
  });
});

it('gives a banner of a feature room, unless it floats over the screen', async () => {
  const top = () => heading('Page not found').element().getBoundingClientRect().top;
  const { show } = setup({ vault: fakeVault() });
  const root = show();
  await expect.element(heading('Page not found')).toBeVisible();
  const before = top();
  const panel = (floats: boolean): PanelDef => ({
    slot: 'banner',
    id: 'test',
    order: 100,
    title: () => 'Test',
    load: async () => ({
      default: () => (
        <p data-floating={floats || undefined} class={floats ? 'visually-hidden' : ''}>
          {floats ? 'Floats' : 'Stands'}
        </p>
      ),
    }),
  });
  registered.panels = [panel(true)];
  render(null, root);
  show();
  await expect.element(page.getByText('Floats')).toBeInTheDocument();
  expect(top()).toBe(before);
  registered.panels = [panel(false)];
  document.querySelectorAll('body > div').forEach((div) => render(null, div));
  show();
  await expect.element(page.getByText('Stands')).toBeVisible();
  expect(top()).toBeGreaterThan(before);
});
