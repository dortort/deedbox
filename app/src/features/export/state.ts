import { computed, signal } from '@preact/signals';
import type { ReadonlySignal } from '@preact/signals';
import type { ExportProgress, Missing } from '../../export/export.ts';
import type { PlaceKind } from '../../export/place.ts';

/** Leads to the section, from wherever it is. */
export const SECTION = '/settings?export=show';

export type Shown =
  | { state: 'running'; progress: ExportProgress | null; total: { files: number; bytes: number } }
  | { state: 'done'; name: string; place: PlaceKind; missing: readonly Missing[] }
  | { state: 'failed'; message: string };

const shown = signal<Shown | null>(null);
/** The last export of this tab. It goes on while the person looks at other screens. */
export const lastExport: ReadonlySignal<Shown | null> = shown;
export const isExporting = computed(() => shown.value?.state === 'running');

let running: AbortController | null = null;

export interface Run {
  signal: AbortSignal;
  /** Does nothing any more once the export has been stopped. */
  show: (next: Shown) => void;
  end: () => void;
}

/** Null while another export is under way. */
export function begin(): Run | null {
  if (running) return null;
  const mine = new AbortController();
  running = mine;
  return {
    signal: mine.signal,
    show(next) {
      if (!mine.signal.aborted) shown.value = next;
    },
    end() {
      if (running === mine) running = null;
    },
  };
}

/** Stops an export that is under way, and forgets one that is over. */
export function cancelExport(): void {
  running?.abort();
  running = null;
  shown.value = null;
}
