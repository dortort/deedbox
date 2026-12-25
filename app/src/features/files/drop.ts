import { signal } from '@preact/signals';
import type { ReadonlySignal } from '@preact/signals';
import type { App } from '../../app.ts';
import { attempt } from '../../shell/attempt.ts';
import { route } from '../../shell/router.ts';
import { mayAdd } from '../../uploads/dest.ts';
import { droppedFiles } from '../../uploads/folders.ts';
import type { FileDest } from '../../vault/ops/files.ts';
import { dropDestOf } from './places.ts';

/** While files are dragged, `dragover` comes several times a second. It just stops when they leave. */
const GONE_MS = 500;

const target = signal<FileDest | null>(null);
/** Where files go if they are dropped now. Null while none are dragged over a place for them. */
export const dropTarget: ReadonlySignal<FileDest | null> = target;

/** Makes the whole window a place to drop files. What is dropped goes where the screen belongs. */
export function watchDrops(app: App): () => void {
  let gone: ReturnType<typeof setTimeout> | undefined;
  const clear = () => {
    clearTimeout(gone);
    target.value = null;
  };

  const destination = () => {
    const v = app.vault.peek();
    const { path, query } = route.peek();
    const dest = dropDestOf(path, query);
    const isBehindDialog = document.querySelector('dialog[open]') !== null;
    if (!v?.editable.peek() || !dest || isBehindDialog || !mayAdd(v, dest)) return null;
    return { v, dest, docType: path === '/add' ? query.get('docType') : null };
  };

  const onDrag = (event: DragEvent) => {
    const { dataTransfer, defaultPrevented } = event;
    if (defaultPrevented || !dataTransfer?.types.includes('Files')) return;
    // Without this the browser would leave the app and open the file, wherever it is dropped.
    event.preventDefault();
    const found = destination();
    if (event.type === 'drop') {
      clear();
      if (!found) return;
      const { v, dest, docType } = found;
      const reading = droppedFiles(dataTransfer);
      void attempt(async () => {
        const [{ addFiles }, { picked, unreadable }] = await Promise.all([
          import('./add.ts'),
          reading,
        ]);
        await addFiles(v, dest, picked, docType, unreadable);
      });
      return;
    }
    dataTransfer.dropEffect = found ? 'copy' : 'none';
    target.value = found?.dest ?? null;
    clearTimeout(gone);
    gone = setTimeout(clear, GONE_MS);
  };

  const events = ['dragenter', 'dragover', 'drop'] as const;
  for (const name of events) addEventListener(name, onDrag);
  return () => {
    clear();
    for (const name of events) removeEventListener(name, onDrag);
  };
}
