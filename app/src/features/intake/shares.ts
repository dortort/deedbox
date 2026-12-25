import { computed, signal } from '@preact/signals';
import type { ReadonlySignal } from '@preact/signals';
import type { App } from '../../app.ts';
import type { Draft } from '../../store/cache.ts';

/** What another app has handed over at once. */
export interface Share {
  id: string;
  files: File[];
}

const KEPT_MS = 24 * 60 * 60_000;

const kept = signal<readonly Share[]>([]);
const underway = signal<ReadonlySet<string>>(new Set());

export const shares: ReadonlySignal<readonly Share[]> = kept;
/** The IDs of those that are being added now. */
export const adding: ReadonlySignal<ReadonlySet<string>> = underway;
export const waiting = computed(() => kept.value.filter(({ id }) => !underway.value.has(id)));

function shareOf({ id, meta, parts }: Draft): Share {
  const { names } = meta as { names: string[] };
  const files = parts.map((part, i) => new File([part], names[i] ?? '', { type: part.type }));
  return { id, files };
}

/** Takes over what the service worker holds, and lets go of what nobody has added for a day. */
export async function takeIn({ cache, clock }: Pick<App, 'cache' | 'clock'>): Promise<void> {
  await cache.adoptIncoming();
  const oldest = new Date(clock.now() - KEPT_MS).toISOString();
  const drafts = await cache.drafts('shared');
  const isOld = ({ createdAt, id }: Draft) => createdAt < oldest && !underway.peek().has(id);
  await Promise.all(drafts.filter(isOld).map(({ id }) => cache.dropDraft(id)));
  const known = kept.peek();
  kept.value = drafts
    .filter((draft) => !isOld(draft))
    // The same object, so that a screen which shows it does not begin anew.
    .map((draft) => known.find(({ id }) => id === draft.id) ?? shareOf(draft));
}

export async function letGo({ cache }: Pick<App, 'cache'>, id: string): Promise<void> {
  await cache.dropDraft(id);
  kept.value = kept.peek().filter((share) => share.id !== id);
}

/** They stay on this device until `work` is over, so that a page that closes loses nothing. */
export async function whileAdding<T>(id: string, work: () => Promise<T>): Promise<T> {
  underway.value = new Set([...underway.peek(), id]);
  try {
    return await work();
  } finally {
    underway.value = new Set([...underway.peek()].filter((other) => other !== id));
  }
}

/** For a sign-out. The cache has been emptied by then. */
export function forgetShares(): void {
  kept.value = [];
}
