import { signal } from '@preact/signals';
import type { ReadonlySignal } from '@preact/signals';

const ready = signal(false);
export const updateReady: ReadonlySignal<boolean> = ready;

let waiting: ServiceWorker | null = null;

/** Registers the service worker and notices when a newer one waits for the person's consent. */
export async function watchForUpdates(
  container: ServiceWorkerContainer,
  url: string,
): Promise<void> {
  // Without a controller the page came from the network and the first worker is simply installing.
  const offer = (worker: ServiceWorker | null) => {
    if (!worker || !container.controller) return;
    waiting = worker;
    ready.value = true;
  };
  const registration = await container.register(url);
  offer(registration.waiting);
  registration.addEventListener('updatefound', () => {
    const worker = registration.installing;
    worker?.addEventListener('statechange', () => {
      if (worker.state === 'installed') offer(worker);
    });
  });
  document.addEventListener('visibilitychange', () => {
    // Offline is the usual reason for this to fail.
    if (document.visibilityState === 'visible') void registration.update().catch(() => {});
  });
}

/** Other tabs keep the old version until they are reloaded themselves. */
export function applyUpdate(container: ServiceWorkerContainer, reload: () => void): void {
  if (waiting?.state !== 'installed') {
    reload();
    return;
  }
  container.addEventListener('controllerchange', reload, { once: true });
  // oxlint-disable-next-line unicorn/require-post-message-target-origin -- a worker has none
  waiting.postMessage({ type: 'activate' });
}
