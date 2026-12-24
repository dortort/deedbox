import { signal } from '@preact/signals';
import type { ReadonlySignal, Signal } from '@preact/signals';
import type { App } from '../app.ts';
import { NewerSchema } from '../core/errors.ts';
import { canonicalJson } from '../core/json.ts';
import type { Json } from '../core/json.ts';
import type { DriveItem, NewItem } from '../google/drive.ts';
import type { CachedItem, OutboxEntry } from '../store/cache.ts';
import type { Register, Sealed } from '../vault/formats.ts';
import { converge, RECHECK_MS, RETRY_MS, retryAt } from './converge.ts';
import { exclusively, pendingPatch, show } from './items.ts';
import { CURRENT_SCHEMA, fence, schemaOf, upcast } from './migrate.ts';
import { covers, merge, purge, registerAt, registers } from './registers.ts';
import { createWake } from './wake.ts';

export interface DocRef {
  fileId: string;
  /** Made with the first save if the file does not exist. */
  create?: NewItem;
  /** The members of a new document that are not registers, such as kind, id and createdAt. */
  base?: { [key: string]: Json };
  /** What other copies of the document hold. The edit replaces it, and it becomes part of this one. */
  also?: Json | undefined;
}

export type DocState = 'saved' | 'saving' | 'waiting';

export interface Docs {
  get<T>(fileId: string): T | undefined;
  edit<T>(ref: DocRef, change: (e: Editor, current: T | undefined) => void): Promise<void>;
  flush(): Promise<void>;
  state(fileId: string): ReadonlySignal<DocState>;
  settled(fileId: string): Promise<void>;
  overruled: ReadonlySignal<Overruled[]>;
}

export interface Editor {
  /** With `e`, the sealed value is stored and `v` is not. */
  set(path: string[], v: Json, extra?: RegisterExtra): void;
  del(path: string[]): void;
  /** Brings a register as it is, with the time and person it has, so what is newer still wins. */
  adopt(path: string[], register: Register<unknown>): void;
}

export interface RegisterExtra {
  src?: string;
  by?: string;
  sensitive?: true;
  e?: Sealed;
}

export interface Overruled {
  fileId: string;
  path: string[];
  mine: Register;
  theirs: Register;
}

/** What this tab knows of one vault, by Drive ID. The feed and the documents write it, the model reads it. */
export type Items = Signal<ReadonlyMap<string, CachedItem>>;

export type SyncDeps = Pick<App, 'auth' | 'cache' | 'clock' | 'drive' | 'http' | 'locks'>;

/** How long an uploaded edit waits for its last check. One that was never sent waits for ever. */
const CHECK_LIFE = 30 * 86_400_000;

/** An edit that was saved so much later was held up. */
const LATE_MS = 60_000;

/**
 * `vaultId` is the cache partition: the vault's ID, or 'private' for the private store. `onLate`
 * hears of each save of an edit that was made some time before, as after a new sign-in.
 */
export function createDocs(
  d: SyncDeps,
  vaultId: string,
  items: Items,
  onLate: (fileId: string) => void = () => {},
): Docs {
  const { auth, cache, clock, http, locks } = d;
  const states = new Map<string, Signal<DocState>>();
  const settling = new Map<string, (() => void)[]>();
  const overruled = signal<Overruled[]>([]);
  const wake = createWake(clock, () => void flush());

  function stateOf(fileId: string): Signal<DocState> {
    let state = states.get(fileId);
    if (!state) states.set(fileId, (state = signal<DocState>('saved')));
    return state;
  }

  function currentDoc(fileId: string): Json | undefined {
    const doc = items.value.get(fileId)?.doc;
    return doc === undefined ? undefined : upcast(doc);
  }

  function record(
    { base, also }: DocRef,
    current: Json | undefined,
    change: (e: Editor) => void,
  ): Json | null {
    const schema = { schema: CURRENT_SCHEMA };
    let patch: Json | undefined =
      current === undefined && base ? { ...base, ...schema } : undefined;
    if (!covers(merge(current, patch), also)) patch = merge(patch ?? schema, also);
    let seen = merge(current, patch);

    function put(path: string[], register: Register<unknown>): void {
      const node = register as unknown as Json;
      const nested = path.reduceRight((inner, key) => Object.fromEntries([[key, inner]]), node);
      if (covers(seen, nested)) return;
      patch = merge(patch ?? schema, nested);
      seen = merge(seen, nested);
    }

    function write(path: string[], by: string, content: Content): void {
      const before = registerAt(seen, path);
      if (before && sameContent(before, content)) return;
      const now = clock.now() + http.serverOffset();
      // Later than the value it replaces, whatever the clocks say.
      const t = new Date(Math.max(now, (Date.parse(before?.t ?? '') || 0) + 1)).toISOString();
      put(path, { ...content, t, by });
    }

    change({
      set: (path, v, { by = me(), e, ...extra } = {}) =>
        write(path, by, e ? { v: null, ...extra, e } : { v, ...extra }),
      del: (path) => write(path, me(), { v: null, del: true }),
      adopt: put,
    });
    return patch ?? null;
  }

  function me(): string {
    if (auth.state.value.status === 'signed-out') throw new Error('nobody is signed in');
    return auth.state.value.account.memberId;
  }

  function noteLosses(fileId: string, patch: Json, saved: Json | undefined): void {
    const lost: Overruled[] = [];
    for (const [path, mine] of registers(patch)) {
      const theirs = registerAt(saved, path);
      if (!theirs || theirs.by === mine.by || mine.by === 'pipeline') continue;
      if (!sameContent(mine, theirs)) lost.push({ fileId, path, mine, theirs });
    }
    if (lost.length > 0) {
      overruled.value = [
        ...without(fileId, new Set(lost.map(({ path }) => path.join('\0')))),
        ...lost,
      ];
    }
  }

  function without(fileId: string, paths: Set<string>): Overruled[] {
    return overruled.value.filter(
      (entry) => entry.fileId !== fileId || !paths.has(entry.path.join('\0')),
    );
  }

  /** Runs under the lock of the file. */
  async function save(fileId: string): Promise<void> {
    const state = stateOf(fileId);
    const entries: (OutboxEntry & { key: number })[] = [];
    for (const entry of await cache.outbox(vaultId)) {
      if (entry.fileId !== fileId) continue;
      const uploadedAt = Date.parse(entry.uploadedAt ?? '');
      if (clock.now() - uploadedAt >= CHECK_LIFE) await cache.dropOutbox(entry.key);
      else entries.push(entry);
    }
    const patch = pendingPatch(entries, fileId);
    if (patch === undefined) return finish(fileId);

    const sent = entries.every((entry) => entry.uploadedAt !== undefined);
    if (sent) {
      const last = Math.max(...entries.map((entry) => Date.parse(entry.uploadedAt ?? '')));
      if (clock.now() < last + RECHECK_MS) {
        state.value = 'saved';
        return wake(last + RECHECK_MS);
      }
    } else {
      state.value = 'saving';
    }

    const create = entries.find((entry) => entry.create)?.create;
    const saved = await converge<Json | undefined>(
      d,
      { fileId, ...(create && { create }) },
      {
        parse: (text) => (text ? upcast(JSON.parse(text) as Json) : undefined),
        next(remote) {
          if (schemaOf(remote) > CURRENT_SCHEMA) throw new NewerSchema();
          if (covers(remote, patch)) return null;
          const now = clock.now() + http.serverOffset();
          // A deletion of ours has to get there, or nobody else would ever hear of it.
          return JSON.stringify(purge(merge(remote, patch) ?? null, now, patch));
        },
      },
    );
    if (!saved) {
      state.value = 'waiting';
      return wake(clock.now() + RETRY_MS);
    }
    noteLosses(fileId, patch, saved.value);
    const madeAt = Math.min(...entries.map(({ createdAt }) => Date.parse(createdAt)));
    if (saved.wrote && clock.now() - madeAt > LATE_MS) onLate(fileId);

    const confirmed = sent && !saved.wrote;
    await exclusively(items, async () => {
      // Edits made during the save are on screen already, so merge instead of replacing.
      const doc = merge(currentDoc(fileId), saved.value);
      const shown = doc === undefined ? { item: saved.item } : { item: saved.item, doc };
      const put = saved.item.trashed ? [] : [shown];
      const uploadedAt = new Date(clock.now()).toISOString();
      await cache.apply(vaultId, { put, remove: [] });
      for (const entry of entries) {
        if (confirmed) await cache.dropOutbox(entry.key);
        else await cache.apply(vaultId, { put: [], remove: [], outbox: { ...entry, uploadedAt } });
      }
      show(items, put);
    });
    // Again from the top: a newer edit may be waiting, and this decides what comes next.
    await save(fileId);
  }

  function finish(fileId: string): void {
    stateOf(fileId).value = 'saved';
    for (const resolve of settling.get(fileId) ?? []) resolve();
    settling.delete(fileId);
  }

  async function flushFile(fileId: string): Promise<void> {
    const state = stateOf(fileId);
    // What has been uploaded stays 'saved' while it waits for its last check.
    const hold = () => {
      if (state.value === 'saving') state.value = 'waiting';
    };
    try {
      if (auth.state.value.status !== 'active') hold();
      // Before the lock: a tab whose token expired must not hold up one that can save.
      await auth.token();
      await locks.run(`doc:${fileId}`, () => save(fileId));
    } catch (error) {
      hold();
      const at = retryAt(clock.now(), error);
      if (at !== null) wake(at);
    }
  }

  async function flush(): Promise<void> {
    const files = new Set<string>();
    for (const { fileId, uploadedAt } of await cache.outbox(vaultId)) {
      files.add(fileId);
      if (uploadedAt === undefined) stateOf(fileId).value = 'saving';
    }
    for (const fileId of settling.keys()) files.add(fileId);
    const saves = Promise.all([...files].map(flushFile));
    // Saves go on by themselves after a new sign-in. Nobody should have to wait for that.
    if (auth.state.value.status === 'active') await saves;
  }

  return {
    get: <T>(fileId: string) => currentDoc(fileId) as T | undefined,

    async edit<T>(ref: DocRef, change: (e: Editor, current: T | undefined) => void) {
      const { fileId, create } = ref;
      const edited = await exclusively(items, async () => {
        const current = currentDoc(fileId);
        if (fence.value) throw new NewerSchema();
        const patch = record(ref, current, (e) => change(e, current as T | undefined));
        if (patch === null) return false;
        const createdAt = new Date(clock.now()).toISOString();
        const item =
          items.value.get(fileId)?.item ?? (create && newItem(fileId, create, createdAt));
        const put = item ? [{ item, doc: merge(current, patch) ?? null }] : [];
        const outbox = { fileId, patch, createdAt, ...(create && { create }) };
        await cache.apply(vaultId, { put, remove: [], outbox });
        show(items, put);
        const paths = [...registers(patch)].map(([path]) => path.join('\0'));
        overruled.value = without(fileId, new Set(paths));
        return true;
      });
      if (!edited) return;
      stateOf(fileId).value = 'saving';
      void flushFile(fileId);
    },

    flush,
    state: stateOf,

    async settled(fileId) {
      const entries = await cache.outbox(vaultId);
      if (!entries.some((entry) => entry.fileId === fileId)) return;
      await new Promise<void>((resolve) => {
        settling.set(fileId, [...(settling.get(fileId) ?? []), resolve]);
        void flushFile(fileId);
      });
    },

    overruled,
  };
}

type Content = Omit<Register, 't' | 'by'>;

function contentOf({ v, src, sensitive, e, del }: Content): string {
  return canonicalJson({ v, src, sensitive, e, del });
}

function sameContent(a: Content, b: Content): boolean {
  return contentOf(a) === contentOf(b);
}

/** Shown until Drive has answered with the real one. */
function newItem(id: string, create: NewItem, now: string): DriveItem {
  return {
    ...create,
    id,
    mimeType: create.mimeType ?? 'text/plain',
    createdTime: now,
    modifiedTime: now,
    trashed: false,
    ownedByMe: true,
    capabilities: {
      canEdit: true,
      canTrash: true,
      canDelete: true,
      canShare: true,
      canAddChildren: false,
    },
  };
}
