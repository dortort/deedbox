import { signal } from '@preact/signals';
import type { ReadonlySignal } from '@preact/signals';
import type { DriveItem } from '../../google/drive.ts';
import { isMissing, isPassing } from '../../sync/converge.ts';
import { openContent } from '../../vault/content.ts';
import { findTagged } from '../../vault/find.ts';
import type { OpenVault } from '../../vault/open.ts';
import { uploadTo } from '../../vault/ops/files.ts';
import { t } from './strings.ts';
import { lettersOf, MARKDOWN } from './which.ts';

const FILE_NAME = 'Letter.md';
/** Drive keeps about a hundred versions, so typing must not make one per word. */
const IDLE_MS = 2000;
const RETRY_MS = 30_000;
/** What a save has read is out of date after this, for example when a laptop was closed. */
const ROUND_MS = 30_000;

export type SaveState = 'saved' | 'unsaved' | 'saving' | 'failed';

/** One version of a letter on its way between a screen and Drive. */
export interface Letter {
  /** Null until it has been read. */
  text: ReadonlySignal<string | null>;
  state: ReadonlySignal<SaveState>;
  /** Why it could not be read, or saved. */
  error: ReadonlySignal<unknown>;
  /** Null as long as nothing has been written. It changes when a version of one's own begins. */
  fileId: ReadonlySignal<string | null>;
  /** A version that somebody else wrote at the same time. */
  other: ReadonlySignal<string | null>;
  load(): Promise<void>;
  put(text: string): void;
  /** Saves now. It never rejects: see `error`. */
  flush(): Promise<void>;
  /** Reads it again when another device has changed it and nothing here waits to be saved. */
  follow(): void;
  isUnsaved(): boolean;
  close(): void;
}

interface Base {
  /** Names one content of the file. */
  head: string;
  text: string;
}

/** A save, between the version it was made from and the one it has made. */
interface Unchecked {
  id: string;
  before: Base;
  after: string;
}

interface Slipped {
  author: string;
  text: string;
}

const headOf = (item: DriveItem | undefined) => item?.headRevisionId ?? item?.md5Checksum ?? '';

const copyName = (name: string) => t('versionName', { name: name || t('somebody') });

/**
 * Drive cannot write on a condition. So a save looks whether the file is still what it was, and
 * afterwards whether another one slipped in between. Either way both texts are kept, because
 * nobody can merge two versions of a letter but the people who wrote them.
 */
export function createLetter(v: OpenVault, pageId: string, given: string | null = null): Letter {
  const { app, feed, model } = v;
  const { drive } = app;
  const text = signal<string | null>(null);
  const state = signal<SaveState>('saved');
  const error = signal<unknown>(null);
  const fileId = signal<string | null>(given);
  const other = signal<string | null>(null);
  let base: Base | null = null;
  /** What was sent last, for when the answer got lost. */
  let sent: string | null = null;
  /** A save that has not been compared with those of other people yet. */
  let unchecked: Unchecked | null = null;
  /** New files whose upload may have worked although nobody heard of it. */
  const starting = new Map<string, { id: string; text: string }>();
  let timer: ReturnType<typeof setTimeout> | undefined;
  let last: Promise<void> = Promise.resolve();
  let isLogged = false;

  const known = () => base?.text ?? '';
  const isTyped = () => text.peek() !== null && text.peek() !== known();
  const isUnsaved = () => isTyped() || unchecked !== null;

  async function contentOf(id: string, revisionId?: string): Promise<string> {
    return (await drive.content(id, revisionId === undefined ? {} : { revisionId })).text();
  }

  async function read(): Promise<Base | null> {
    const id = fileId.peek() ?? lettersOf(v, pageId)[0]?.id;
    if (id === undefined) return null;
    if (v.editable.peek()) await feed.ingest([id]);
    const item = model.item(id);
    // Of a file that is gone, the next save makes a new one.
    if (!item && given === null) return null;
    fileId.value = id;
    // Taken before the content, so that a newer one is noticed later and not taken for this one.
    const head = headOf(item);
    return { head, text: await (await openContent(v, id)).text() };
  }

  async function load(): Promise<void> {
    try {
      const found = await read();
      if (isUnsaved()) return;
      base = found;
      text.value = known();
      error.value = null;
    } catch (cause) {
      if (text.peek() === null) error.value = cause;
    }
  }

  /** Uploads a version as a file of its own. Repeated, it goes on with what it had begun. */
  async function start(key: 'mine' | 'theirs', content: string, name: string): Promise<Base> {
    const [id = ''] = starting.has(key) ? [] : await drive.ids(1);
    const begun = starting.get(key) ?? { id, text: content };
    starting.set(key, begun);
    const docType = model.pages.peek().get(pageId)?.type?.expects[0];
    await uploadTo(v, { to: 'page', pageId }, new File([begun.text], name, { type: MARKDOWN }), {
      source: 'letter',
      id: begun.id,
      ...(docType !== undefined && { docType }),
    });
    starting.delete(key);
    if (key === 'mine') fileId.value = begun.id;
    else other.value = begun.id;
    return { head: headOf(model.item(begun.id)), text: begun.text };
  }

  function myName(): string {
    const session = app.auth.state.peek();
    return session.status === 'signed-out' ? '' : session.account.name;
  }

  async function create(mine: string): Promise<void> {
    // Another device may have begun the letter as well, and this one not have heard of it.
    await feed.ingest(await findTagged(v, { kind: 'file', id: pageId, src: 'letter' }));
    const there = lettersOf(v, pageId).find(({ id }) => id !== starting.get('mine')?.id);
    base = await start('mine', mine, there ? copyName(myName()) : FILE_NAME);
    if (there) other.value = there.id;
  }

  /** The model may not know yet that the file is gone. */
  async function createAnew(gone: string, mine: string): Promise<void> {
    await feed.ingest([gone]);
    return create(mine);
  }

  async function replace(id: string, before: Base, mine: string): Promise<void> {
    const deadline = app.clock.now() + ROUND_MS;
    const item = await drive.get(id, { deadline });
    if (item.trashed) return createAnew(id, mine);
    let now = before;
    if (headOf(item) !== before.head) {
      now = { head: headOf(item), text: await contentOf(id) };
      if (now.text === mine) {
        base = now;
        await feed.ingest([item]);
        return;
      }
      if (now.text !== before.text && now.text !== sent) {
        base = await start('mine', mine, copyName(myName()));
        other.value = id;
        await feed.ingest([item]);
        return;
      }
    }
    sent = mine;
    const saved = await drive.replaceText(id, mine, MARKDOWN, { deadline });
    base = { head: headOf(saved), text: mine };
    unchecked = { id, before: now, after: base.head };
    await feed.ingest([saved]);
    if (!isLogged) v.log({ type: 'letter.save', page: pageId, file: id });
    isLogged = true;
  }

  /** What somebody else saved between the look at the file and the upload. */
  async function slippedIn({ id, before, after }: Unchecked): Promise<Slipped | null> {
    try {
      const revisions = await drive.revisions(id);
      const between = revisions[revisions.findIndex((revision) => revision.id === after) - 1];
      if (!between || between.id === before.head) return null;
      // Of the versions before the last, Drive hands out only those it was told to keep.
      if (!between.keepForever) await drive.keepRevision(id, between.id, true);
      const author = between.lastModifyingUser?.displayName ?? '';
      return { author, text: await contentOf(id, between.id) };
    } catch (cause) {
      // Whoever deleted the file has deleted its versions too. The next words make a new one.
      if (isMissing(cause)) return null;
      throw cause;
    }
  }

  /** Brings back what somebody else saved in the middle of a save. */
  async function check(): Promise<void> {
    if (!unchecked) return;
    const found = await slippedIn(unchecked);
    if (found && ![unchecked.before.text, base?.text, sent].includes(found.text)) {
      await start('theirs', found.text, copyName(found.author));
    }
    unchecked = null;
  }

  async function round(mine: string): Promise<void> {
    await check();
    if (known() === mine) return;
    const id = fileId.peek();
    if (id === null || !base) await create(mine);
    else {
      await replace(id, base, mine).catch((cause: unknown) => {
        if (!isMissing(cause)) throw cause;
        return createAnew(id, mine);
      });
    }
    await check();
  }

  async function save(): Promise<void> {
    if (!isUnsaved()) return;
    state.value = 'saving';
    try {
      await app.locks.run(`letter:${pageId}`, async () => {
        while (isUnsaved()) {
          const mine = text.peek() ?? '';
          await round(mine);
          // Whatever was typed meanwhile waits for its own pause.
          if (known() === mine) break;
        }
      });
      error.value = null;
      state.value = isTyped() ? 'unsaved' : 'saved';
    } catch (cause) {
      error.value = cause;
      state.value = 'failed';
      if (isPassing(cause)) wait(RETRY_MS);
    }
  }

  function flush(): Promise<void> {
    clearTimeout(timer);
    last = last.then(save);
    return last;
  }

  function wait(ms: number): void {
    clearTimeout(timer);
    timer = setTimeout(() => void flush(), ms);
  }

  return {
    text,
    state,
    error,
    fileId,
    other,
    load,
    flush,
    isUnsaved,
    put(next) {
      text.value = next;
      if (state.peek() === 'saved') state.value = 'unsaved';
      wait(IDLE_MS);
    },
    follow() {
      const id = fileId.peek() ?? lettersOf(v, pageId)[0]?.id;
      if (id === undefined || isUnsaved() || state.peek() === 'saving') return;
      if (headOf(model.item(id)) !== (base?.head ?? '')) void load();
    },
    close: () => clearTimeout(timer),
  };
}
