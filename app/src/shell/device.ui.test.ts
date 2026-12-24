import { signal } from '@preact/signals';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { App } from '../app.ts';
import type { AuthState } from '../google/auth.ts';
import { locale } from '../i18n/messages.ts';
import type { PrefsDoc } from '../vault/formats.ts';
import { showNotice } from './notice.ts';
import { followPreferences } from './preferences.ts';
import { applyStoredTheme, setTheme } from './theme.ts';
import { applyUpdate, updateReady, watchForUpdates } from './updates.ts';

const shownTheme = () => document.documentElement.dataset.theme;

beforeEach(() => localStorage.clear());
afterEach(() => {
  setTheme('system');
  localStorage.clear();
});

describe('theme', () => {
  it('is remembered on this device and shown before anything is loaded', () => {
    setTheme('dark');
    expect(shownTheme()).toBe('dark');
    delete document.documentElement.dataset.theme;
    applyStoredTheme();
    expect(shownTheme()).toBe('dark');
    setTheme('system');
    expect(shownTheme()).toBeUndefined();
  });

  it('takes nothing else', () => {
    setTheme('neon');
    expect(localStorage.getItem('deedbox.theme')).toBe('system');
    localStorage.setItem('deedbox.theme', 'neon');
    applyStoredTheme();
    expect(shownTheme()).toBeUndefined();
  });
});

it('preferences from Drive set theme and language once there is a token', async () => {
  const account = { memberId: 'a', email: '', name: '', photoUrl: null };
  const state = signal<AuthState>({ status: 'expired', account });
  const value = signal<PrefsDoc | undefined>(undefined);
  const load = vi.fn(async () => {
    value.value = { ui: { theme: { v: 'dark' }, locale: { v: 'xx' } } } as unknown as PrefsDoc;
    return value.value;
  });
  const doc = vi.fn(() => ({ value, load }));
  const stop = followPreferences({ auth: { state }, private: { doc } } as unknown as App);
  expect(load).not.toHaveBeenCalled();
  // As the first household leaves it, before anybody has chosen anything.
  value.value = { schema: 1, kind: 'prefs', vaults: {} };
  expect(shownTheme()).toBeUndefined();
  state.value = { status: 'active', account, expiresAt: 1 };
  await expect.poll(shownTheme).toBe('dark');
  expect(locale.value).toBe('en');
  state.value = { status: 'signed-out' };
  value.value = { ui: { theme: { v: 'light' } } } as unknown as PrefsDoc;
  expect(shownTheme()).toBe('dark');
  expect(doc).toHaveBeenCalledOnce();
  stop();
});

it('a notice shows its text and its one action', () => {
  const root = document.createElement('div');
  root.textContent = 'old';
  const link = document.createElement('a');
  link.textContent = 'Open';
  showNotice(root, { text: 'Framed', action: link });
  expect(root.querySelector('main')?.textContent).toBe('DeedboxFramedOpen');
  expect(root.querySelector('a')).toBe(link);
});

describe('updates', () => {
  class FakeWorker extends EventTarget {
    state = 'installing';
    postMessage = vi.fn();
    become(state: string) {
      this.state = state;
      this.dispatchEvent(new Event('statechange'));
    }
  }
  function fakeContainer(controlled: boolean) {
    const registration = Object.assign(new EventTarget(), {
      waiting: null as FakeWorker | null,
      installing: null as FakeWorker | null,
      update: vi.fn(async () => {}),
    });
    const register = vi.fn(async () => registration);
    const container = Object.assign(new EventTarget(), {
      controller: controlled ? {} : null,
      register,
    });
    const find = () => {
      const worker = new FakeWorker();
      registration.installing = worker;
      registration.dispatchEvent(new Event('updatefound'));
      return worker;
    };
    return {
      registration,
      register,
      container: container as unknown as ServiceWorkerContainer,
      find,
    };
  }

  it('the first install is no update; a later one waits for consent, lets forms save and reloads once', async () => {
    const first = fakeContainer(false);
    await watchForUpdates(first.container, '/app/sw.js');
    first.find().become('installed');
    expect(updateReady.value).toBe(false);

    const { container, find, register, registration } = fakeContainer(true);
    await watchForUpdates(container, '/app/sw.js');
    expect(register).toHaveBeenCalledWith('/app/sw.js');
    const worker = find();
    expect(updateReady.value).toBe(false);
    worker.become('installed');
    expect(updateReady.value).toBe(true);
    expect(worker.postMessage).not.toHaveBeenCalled();

    const reload = vi.fn();
    const field = document.body.appendChild(document.createElement('textarea'));
    const save = vi.fn(async () => {
      await new Promise((resolve) => setTimeout(resolve, 100));
      expect(worker.postMessage).not.toHaveBeenCalled();
    });
    field.addEventListener('blur', () => void save());
    field.focus();
    await applyUpdate(container, reload);
    expect(save).toHaveBeenCalledOnce();
    field.remove();
    expect(worker.postMessage).toHaveBeenCalledWith({ type: 'activate' });
    expect(reload).not.toHaveBeenCalled();
    container.dispatchEvent(new Event('controllerchange'));
    container.dispatchEvent(new Event('controllerchange'));
    expect(reload).toHaveBeenCalledOnce();

    // Another tab has let the new version in, so this one only has to reload.
    worker.become('activated');
    await applyUpdate(container, reload);
    expect(reload).toHaveBeenCalledTimes(2);

    document.dispatchEvent(new Event('visibilitychange'));
    expect(registration.update).toHaveBeenCalledOnce();
  });
});
