import { computed, effect, untracked } from '@preact/signals';
import { h, render } from 'preact';
import { createApp } from './app.ts';
import type { App } from './app.ts';
import { config } from './config.ts';
import { createLocks } from './core/locks.ts';
import { followConnection } from './core/online.ts';
import { features, startFeatures } from './features.ts';
import { loadGis, requestToken, revokeToken } from './google/gis.ts';
import { createPicker } from './google/picker.ts';
import { xhrPut } from './google/upload.ts';
import { browserClock } from './shell/clock.ts';
import { googleLibrary, loadGoogle } from './shell/google.ts';
import { createHouseholds } from './shell/households.ts';
import { pollWhileVisible } from './shell/polling.ts';
import { followPreferences } from './shell/preferences.ts';
import { startRouter } from './shell/router.ts';
import { Shell } from './shell/Shell.tsx';
import { watchForUpdates } from './shell/updates.ts';
import { openCache } from './store/cache.ts';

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

export async function boot(root: Element): Promise<void> {
  const cache = await openCache();
  const session = await cache.session.get();
  const app = createApp({
    config,
    clock: browserClock,
    locks: createLocks(navigator.locks),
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
  render(h(Shell, { app, households }), root);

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
