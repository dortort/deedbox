import { computed, effect, untracked } from '@preact/signals';
import type { App } from '../app.ts';

const EVERY = 30_000;

/** Asks for changes at once and then every 30 s, while there is a token and somebody is looking. */
export function pollWhileVisible(app: App, page: Document = document): () => void {
  const active = computed(() => app.auth.state.value.status === 'active');
  return effect(() => {
    const vault = app.vault.value;
    if (!vault || !active.value) return;
    const stopped = new AbortController();
    let polling = false;
    const poll = async () => {
      if (polling || page.visibilityState === 'hidden') return;
      polling = true;
      // The feed reports what went wrong in its status.
      await vault.feed.poll().catch(() => {});
      polling = false;
    };
    const loop = async () => {
      while (!stopped.signal.aborted) {
        await poll();
        await app.clock.sleep(EVERY, stopped.signal).catch(() => {});
      }
    };
    untracked(() => void loop());
    const now = () => void poll();
    const { signal } = stopped;
    page.addEventListener('visibilitychange', now, { signal });
    page.defaultView?.addEventListener('focus', now, { signal });
    page.defaultView?.addEventListener('online', now, { signal });
    return () => stopped.abort();
  });
}
