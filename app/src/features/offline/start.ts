import { computed, effect, untracked } from '@preact/signals';
import type { App } from '../../app.ts';
import { readCopies } from '../../offline/copies.ts';

export const JOB = 'offline';

/** Tells every screen of this tab which documents are here, also when another tab ran the job. */
export function followCopies(app: App): () => void {
  const lastRun = computed(() => app.jobs.value?.state.value[JOB]?.lastRun);
  return lastRun.subscribe(() => void readCopies(app.cache).catch(() => {}));
}

/** Keeps the screens, and catches up on what a missing connection or sign-in held up. */
export function catchUp(app: App, container: ServiceWorkerContainer | undefined): () => void {
  let missed = false;
  return effect(() => {
    const jobs = app.jobs.value;
    if (!jobs) {
      missed = false;
      return;
    }
    if (!app.vault.value?.editable.value || app.auth.state.value.status !== 'active') {
      missed = true;
      return;
    }
    // oxlint-disable-next-line unicorn/require-post-message-target-origin -- a worker has none
    void container?.ready.then(({ active }) => active?.postMessage({ type: 'keep' }));
    if (!missed) return;
    missed = false;
    // The state of the job tells what went wrong.
    untracked(() => void jobs.request(JOB).catch(() => {}));
  });
}

/** Some browsers ask the person, so it waits for a click, and until there is something to lose. */
export function askToKeep(
  app: App,
  page: EventTarget,
  storage: StorageManager | undefined,
): () => void {
  const stopped = new AbortController();
  const ask = async (kept: StorageManager) => {
    const model = app.vault.peek()?.model;
    if (!model || model.pages.peek().size + model.files.peek().size === 0) return;
    stopped.abort();
    if (!(await kept.persisted())) await kept.persist();
  };
  if (storage) {
    const onClick = () => void ask(storage).catch(() => {});
    page.addEventListener('click', onClick, { signal: stopped.signal });
  }
  return () => stopped.abort();
}
