import { signal } from '@preact/signals';
import type { ReadonlySignal } from '@preact/signals';
import type { FieldValue } from '../../vault/formats.ts';
import { registerOf, restoreValues } from '../../vault/history.ts';
import type { PastValue, ValuePath } from '../../vault/history.ts';
import type { Page } from '../../vault/model.ts';
import type { OpenVault } from '../../vault/open.ts';
import { editPage } from '../../vault/ops/pages.ts';

/** Drive keeps about a hundred versions, so typing must not make one per word. */
const IDLE = 2000;

export interface Drafts {
  /** What was typed and is not in the record yet, by path. */
  values: ReadonlySignal<ReadonlyMap<string, FieldValue | null>>;
  /** Why the last attempt to save failed. */
  error: ReadonlySignal<unknown>;
  put(path: ValuePath, value: FieldValue | null): void;
  /** Saves now. It never rejects: see `error`. */
  flush(): Promise<void>;
  /** Ends a round of editing. Null when nothing was changed. */
  finish(): Promise<Changes | null>;
}

export interface Changes {
  count: number;
  /** Brings back what was there before, but not over an edit that came later. */
  undo: () => Promise<void>;
}

export function pathKey(path: ValuePath): string {
  return path.join('\0');
}

function pathOf(key: string): ValuePath {
  return key.split('\0') as unknown as ValuePath;
}

interface Round {
  before: PastValue;
  /** The stamp of what was saved here last. */
  savedAt: string | undefined;
}

/** Collects what somebody types into one record and saves it after a pause. */
export function createDrafts(v: OpenVault, pageId: string): Drafts {
  const values = signal<ReadonlyMap<string, FieldValue | null>>(new Map());
  const error = signal<unknown>(null);
  let round = new Map<string, Round>();
  let timer: ReturnType<typeof setTimeout> | undefined;
  let last: Promise<void> = Promise.resolve();
  const page = (): Page | undefined => v.model.pages.peek().get(pageId);
  const stamp = (key: string) => {
    const now = page();
    return now && registerOf(now.doc, pathOf(key))?.t;
  };

  async function save(): Promise<void> {
    const saving = values.peek();
    const now = page();
    if (saving.size === 0 || !now) return;
    const before = [...saving.keys()].map((key): [string, PastValue] => {
      const path = pathOf(key);
      return [key, { path, register: registerOf(now.doc, path) }];
    });
    const stamps = new Map(before.map(([key]) => [key, stamp(key)]));
    try {
      await editPage(v, pageId, (e) => {
        for (const [key, value] of saving) {
          const [first, field = ''] = pathOf(key);
          if (first === 'fields') e.field(field, value);
          else if (first === 'notes') e.notes(typeof value === 'string' ? value : '');
        }
      });
      error.value = null;
    } catch (cause) {
      error.value = cause;
      return;
    }
    for (const [key, past] of before) {
      const savedAt = stamp(key);
      if (savedAt === stamps.get(key)) continue;
      round.set(key, { before: round.get(key)?.before ?? past, savedAt });
    }
    const typedSince = [...values.peek()].filter(([key, value]) => saving.get(key) !== value);
    values.value = new Map(typedSince);
  }

  function flush(): Promise<void> {
    clearTimeout(timer);
    last = last.then(save);
    return last;
  }

  return {
    values,
    error,
    flush,
    put(path, value) {
      values.value = new Map(values.peek()).set(pathKey(path), value);
      clearTimeout(timer);
      timer = setTimeout(() => void flush(), IDLE);
    },
    async finish() {
      await flush();
      const done = round;
      round = new Map();
      if (done.size === 0) return null;
      const undo = async () => {
        const own = [...done].filter(([key, { savedAt }]) => stamp(key) === savedAt);
        await restoreValues(
          v,
          pageId,
          own.map(([, { before }]) => before),
        );
      };
      return { count: done.size, undo };
    },
  };
}
