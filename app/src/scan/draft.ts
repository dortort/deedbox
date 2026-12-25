import { signal } from '@preact/signals';
import type { ReadonlySignal } from '@preact/signals';
import type { Json } from '../core/json.ts';
import { createLimit } from '../core/limit.ts';
import type { OpenVault } from '../vault/open.ts';
import type { SheetPhoto } from './assemble.ts';
import { WHOLE } from './geometry.ts';
import type { Quad } from './geometry.ts';
import type { Look } from './pixels.ts';

export interface ScanPage extends SheetPhoto {
  id: string;
  /** False while the whole photo counts, because no edges of a page were found in it. */
  found: boolean;
}

export interface ScanChoices {
  /** Empty until somebody types one. */
  name: string;
  look: Look;
  /** What the scan is for, as the query of the screen. Empty for the Inbox. */
  target: string;
}

/**
 * The pages that somebody has photographed and not sent yet. They are kept on this device, because
 * phones end a tab while its camera is open.
 */
export interface ScanDraft {
  pages: ReadonlySignal<readonly ScanPage[]>;
  choices: ReadonlySignal<ScanChoices>;
  /** With the corners that were found, if any. */
  add(photo: Blob, corners: Quad | null): Promise<void>;
  /** Another photo of the same page. */
  retake(id: string, photo: Blob, corners: Quad | null): Promise<void>;
  change(id: string, patch: Partial<Pick<ScanPage, 'quad' | 'turns' | 'found'>>): Promise<void>;
  reorder(ids: readonly string[]): Promise<void>;
  /** The result brings the page back. */
  remove(id: string): Promise<() => Promise<void>>;
  choose(patch: Partial<ScanChoices>): Promise<void>;
  clear(): Promise<void>;
}

/** How a page or the choices are stored. Each page is a draft of its own, so that only it is written again. */
type Meta =
  | { vault: string; page: { position: number; quad: Quad; turns: number; found: boolean } }
  | { vault: string; choices: ScanChoices };

const START: ScanChoices = { name: '', look: 'clean', target: '' };

const drafts = new WeakMap<OpenVault, Promise<ScanDraft>>();

/** The unfinished scan of a household. It is the same one until the household is closed. */
export function scanDraft(v: OpenVault): Promise<ScanDraft> {
  const known = drafts.get(v);
  if (known) return known;
  const loading = load(v);
  drafts.set(v, loading);
  loading.catch(() => drafts.delete(v));
  return loading;
}

const placed = (photo: Blob, corners: Quad | null) => ({
  photo,
  quad: corners ?? WHOLE,
  turns: 0,
  found: corners !== null,
});

async function load({ app, id: vault }: OpenVault): Promise<ScanDraft> {
  const { cache, clock } = app;
  const choicesId = `scan/${vault}`;
  const pages = signal<readonly ScanPage[]>([]);
  const choices = signal(START);

  /** What each page is stored with, of which only the order counts. */
  const positions = new Map<string, number>();
  const found: ScanPage[] = [];
  for (const { id, meta: json, parts } of await cache.drafts('scan')) {
    const meta = json as unknown as Meta;
    if (meta.vault !== vault) continue;
    if ('choices' in meta) choices.value = meta.choices;
    else if (parts[0]) {
      const { position, ...page } = meta.page;
      positions.set(id, position);
      found.push({ id, photo: parts[0], ...page });
    }
  }
  const positionOf = ({ id }: ScanPage) => positions.get(id) ?? -1;
  pages.value = found.toSorted((a, b) => positionOf(a) - positionOf(b));

  // In turn, so that what was done last is what stays.
  const alone = createLimit(1);
  const put = (id: string, meta: Meta, parts: Blob[]) =>
    alone(() =>
      cache.putDraft({
        id,
        kind: 'scan',
        createdAt: new Date(clock.now()).toISOString(),
        meta: meta as unknown as Json,
        parts,
      }),
    );
  const drop = (id: string) => alone(() => cache.dropDraft(id));

  /** Shows the pages at once, and writes those that are new, changed or out of order. */
  async function show(next: readonly ScanPage[]): Promise<void> {
    const before = new Set(pages.peek());
    pages.value = next;
    const writes: Promise<void>[] = [];
    let last = -1;
    for (const page of next) {
      const { id, photo, quad, turns, found: isFound } = page;
      const isInOrder = positionOf(page) > last;
      last = isInOrder ? positionOf(page) : last + 1;
      if (isInOrder && before.has(page)) continue;
      positions.set(id, last);
      const meta = { vault, page: { position: last, quad, turns, found: isFound } };
      writes.push(put(id, meta, [photo]));
    }
    await Promise.all(writes);
  }
  const change = (id: string, patch: Partial<ScanPage>) =>
    show(pages.peek().map((page) => (page.id === id ? { ...page, ...patch } : page)));

  return {
    pages,
    choices,
    add: (photo, corners) =>
      show([...pages.peek(), { id: crypto.randomUUID(), ...placed(photo, corners) }]),
    retake: (id, photo, corners) => change(id, placed(photo, corners)),
    change,
    reorder: (ids) => show(ids.flatMap((id) => pages.peek().find((page) => page.id === id) ?? [])),
    async remove(id) {
      const at = pages.peek().findIndex((page) => page.id === id);
      const page = pages.peek()[at];
      if (!page) return async () => {};
      positions.delete(id);
      pages.value = pages.peek().toSpliced(at, 1);
      await drop(id);
      return () => show(pages.peek().toSpliced(at, 0, page));
    },
    async choose(patch) {
      choices.value = { ...choices.peek(), ...patch };
      await put(choicesId, { vault, choices: choices.peek() }, []);
    },
    async clear() {
      const ids = pages.peek().map((page) => page.id);
      pages.value = [];
      // The look stays, because the next scan is likely to be of the same sort.
      choices.value = { ...START, look: choices.peek().look };
      await Promise.all([...ids, choicesId].map(drop));
    },
  };
}
