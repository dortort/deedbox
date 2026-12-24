import { signal } from '@preact/signals';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { page, userEvent } from 'vitest/browser';
import { expectAccessible, mount } from '../../../test/ui.tsx';
import type { App } from '../../app.ts';
import { closeDialogs, DialogHost } from '../../shell/dialogs.tsx';
import { fence, upcast } from '../../sync/migrate.ts';
import type { OpenVault } from '../../vault/open.ts';
import { actionsFor, panelsFor } from '../../features.ts';
import feature from './feature.ts';
import InstallHint from './InstallHint.tsx';
import InstallPanel from './InstallPanel.tsx';
import OfflineBanner from './OfflineBanner.tsx';

const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15';

const editable = signal(true);
const prefs = signal<object | undefined>(undefined);
const set = vi.fn((path: string[], v: unknown) => {
  prefs.value = { ui: { [path[1] ?? '']: { v } } };
});
const vault = {
  editable,
  app: {
    private: {
      doc: () => ({ value: prefs, edit: async (change: (e: object) => void) => change({ set }) }),
    },
  },
} as unknown as OpenVault;

const ids = (slot: 'banner' | 'home.card' | 'settings.section') =>
  panelsFor(slot, { vault }, [feature]).map(({ id }) => id);
const items = () => actionsFor('account', { vault }, [feature]);

let stop: (() => void) | undefined;
beforeEach(() => {
  editable.value = true;
  prefs.value = undefined;
  stop = feature.start?.({} as App);
});
afterEach(() => {
  closeDialogs();
  dispatchEvent(new Event('appinstalled'));
  stop?.();
  vi.restoreAllMocks();
});

describe('where the browser offers to install', () => {
  it('shows nothing until it does, and asks it once', async () => {
    expect([...items(), ...ids('settings.section'), ...ids('home.card')]).toEqual([]);
    const prompt = vi.fn(async () => {});
    const offer = Object.assign(new Event('beforeinstallprompt', { cancelable: true }), { prompt });
    dispatchEvent(offer);
    expect(offer.defaultPrevented).toBe(true);
    expect(items().map((item) => item.title())).toEqual(['Install Deedbox']);
    expect(ids('settings.section')).toEqual(['install']);
    expect(ids('home.card')).toEqual([]);

    mount(<InstallPanel />);
    await expectAccessible();
    await userEvent.click(page.getByRole('button', { name: 'Install Deedbox' }));
    expect(prompt).toHaveBeenCalledOnce();
    expect(items()).toEqual([]);
  });

  it('takes the offer back once it is installed', () => {
    dispatchEvent(new Event('beforeinstallprompt'));
    expect(items()).toHaveLength(1);
    dispatchEvent(new Event('appinstalled'));
    expect(items()).toEqual([]);
  });
});

describe('on an iPhone', () => {
  beforeEach(() => void vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue(IPHONE));

  it('explains how, with the keyboard too', async () => {
    mount(
      <>
        <InstallHint vault={vault} />
        <DialogHost />
      </>,
    );
    await expectAccessible();
    await userEvent.tab();
    await expect.element(page.getByRole('button', { name: 'Show me how' })).toHaveFocus();
    await userEvent.keyboard('{Enter}');
    const dialog = page.getByRole('dialog', { name: 'Install Deedbox' });
    await expect.element(dialog.getByRole('listitem').nth(1)).toMatchTextContent(/Home Screen/);
    await expectAccessible();
    await userEvent.keyboard('{Escape}');
    await expect.element(dialog).not.toBeInTheDocument();
    await expect.element(page.getByRole('button', { name: 'Show me how' })).toHaveFocus();
  });

  it('hints at it at home until the person has seen enough', async () => {
    expect(ids('home.card')).toEqual(['install']);
    mount(<InstallHint vault={vault} />);
    await userEvent.click(page.getByRole('button', { name: 'Not now' }));
    await vi.waitFor(() => expect(ids('home.card')).toEqual([]));
    expect(ids('settings.section')).toEqual(['install']);
  });

  it('says nothing in the installed app', () => {
    vi.spyOn(window, 'matchMedia').mockReturnValue({ matches: true } as MediaQueryList);
    expect([...items(), ...ids('settings.section'), ...ids('home.card')]).toEqual([]);
  });
});

it('says so for as long as nothing can be changed, unless a newer version is the reason', async () => {
  expect(ids('banner')).toEqual([]);
  editable.value = false;
  expect(ids('banner')).toEqual(['offline']);
  expect(panelsFor('banner', { vault: null }, [feature])).toEqual([]);
  mount(<OfflineBanner />);
  await expect.element(page.getByRole('status')).toMatchTextContent(/You are offline\./);
  await expectAccessible();

  vi.spyOn(console, 'warn').mockImplementation(() => {});
  upcast({ schema: 2 });
  expect(fence.value).toBe(true);
  expect(ids('banner')).toEqual([]);
});
