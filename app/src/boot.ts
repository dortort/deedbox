import { computed, effect, untracked } from '@preact/signals';
import { h, render } from 'preact';
import { createApp } from './app.ts';
import type { App, Locks } from './app.ts';
import { config } from './config.ts';
import { createLocks } from './core/locks.ts';
import { followConnection } from './core/online.ts';
import { wouldLose } from './core/unsaved.ts';
import { features, startFeatures } from './features.ts';
import { loadGis, requestToken, revokeToken } from './google/gis.ts';
import { createPicker } from './google/picker.ts';
import { xhrPut } from './google/upload.ts';
import { appLock, openAppLock } from './lock/appLock.ts';
import type { AppLock } from './lock/appLock.ts';
import { LockScreen } from './lock/LockScreen.tsx';
import { browserPasskeys } from './lock/passkeys.ts';
import { followFocus, setAside } from './lock/setAside.ts';
import { browserClock } from './shell/clock.ts';
import { closeDialogs } from './shell/dialogs.tsx';
import { googleLibrary, loadGoogle } from './shell/google.ts';
import { createHouseholds } from './shell/households.ts';
import { pollWhileVisible } from './shell/polling.ts';
import { followPreferences } from './shell/preferences.ts';
import { startRouter } from './shell/router.ts';
import { Shell } from './shell/Shell.tsx';
import { watchForUpdates } from './shell/updates.ts';
import { openCache } from './store/cache.ts';
import type { Cache } from './store/cache.ts';

/** Features run from boot on, and start afresh when the person signs out. */
function keepFeaturesRunning(app: App): void {
  const signedOut = computed(() => app.auth.state.value.status === 'signed-out');
  let stop = startFeatures(app);
  let wasSignedOut = signedOut.peek();
  effect(() => {
    const isSignedOut = signedOut.value;
    if (isSignedOut && !wasSignedOut) {
      untracked(() => {
        stop();
        stop = startFeatures(app);
      });
    }
    wasSignedOut = isSignedOut;
  });
}

const warn = (event: Event) => event.preventDefault();

/** Every feature already asks the browser to warn somebody who would lose something by leaving. */
function isBusy(): boolean {
  return !window.dispatchEvent(new Event('beforeunload', { cancelable: true }));
}

/** Resolves once this tab may read what is stored. */
async function passLock(root: HTMLElement, cache: Cache, locks: Locks): Promise<AppLock> {
  const passkeys = browserPasskeys(navigator.credentials, location.hostname);
  const lock = await openAppLock({ cache, passkeys, isBusy, reload: () => location.reload() });
  if (lock.state.peek() === 'open') return lock;
  void import('./export/place.ts')
    .then(({ clearCopies }) => clearCopies({ locks }))
    .catch(() => {});
  showLock(root, cache, lock);
  await new Promise<void>((resolve) => {
    effect(() => {
      if (lock.state.value === 'open') resolve();
    });
  });
  return lock;
}

function showLock(root: Element, cache: Cache, lock: AppLock): void {
  render(h(LockScreen, { lock, incomingCount: () => cache.incomingCount() }), root);
}

export async function boot(root: HTMLElement): Promise<void> {
  const cache = await openCache();
  const locks = createLocks(navigator.locks);
  const lock = await passLock(root, cache, locks);
  appLock.value = lock;
  const session = await cache.session.get();
  const app = createApp({
    config,
    clock: browserClock,
    locks,
    cache,
    fetch: globalThis.fetch.bind(globalThis),
    put: xhrPut,
    gis: { loadGis, requestToken, revokeToken },
    picker: createPicker,
    account: session?.account ?? null,
    jobs: features.flatMap((feature) => feature.jobs ?? []),
  });

  followConnection(window, () => navigator.onLine);
  startRouter(features.flatMap((feature) => feature.routes ?? []));
  followPreferences(app);
  pollWhileVisible(app);
  const households = createHouseholds(app);
  keepFeaturesRunning(app);
  let isCovered = lock.record.peek() !== null;
  const isOpen = computed(() => lock.state.value === 'open');
  const lastFocus = followFocus(root);
  let aside: ReturnType<typeof setAside> = null;
  const cover = () => {
    isCovered = true;
    aside = setAside(root, lastFocus);
    if (!aside) closeDialogs();
    showLock(aside?.place ?? root, cache, lock);
  };
  const uncover = () => {
    if (!aside) {
      render(h(Shell, { app, households, ...(isCovered && { after: 'locked' }) }), root);
      return;
    }
    render(null, aside.place);
    aside.bringBack();
    aside = null;
  };
  effect(() => {
    const show = isOpen.value ? uncover : cover;
    untracked(show);
  });
  effect(() => {
    if (!wouldLose.value) return;
    addEventListener('beforeunload', warn);
    return () => removeEventListener('beforeunload', warn);
  });

  void loadGoogle();
  addEventListener('online', () => {
    if (googleLibrary.value === 'failed') void loadGoogle();
  });
  const isSignedOut = computed(() => app.auth.state.value.status === 'signed-out');
  effect(() => {
    // Files shared while the app was closed. They stay where they are when this fails.
    if (!isSignedOut.value) cache.adoptIncoming().catch(console.warn);
  });
  if (import.meta.env.PROD && 'serviceWorker' in navigator) {
    const url = `${import.meta.env.BASE_URL}sw.js`;
    watchForUpdates(navigator.serviceWorker, url).catch(console.warn);
  }
}
