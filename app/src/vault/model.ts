import { computed } from '@preact/signals';
import type { ReadonlySignal } from '@preact/signals';
import { categoryOf, pageType } from '@deedbox/registry';
import type { PageType } from '@deedbox/registry';
import type { Json } from '../core/json.ts';
import type { Capabilities, DriveItem } from '../google/drive.ts';
import type { Items } from '../sync/docs.ts';
import { live } from '../sync/registers.ts';
import { isLocking } from './fieldLock.ts';
import type { FileEntry, ManifestDoc, PageDoc, Register, VaultDoc } from './formats.ts';
import { readTags } from './tags.ts';
import type { TagKind, Tags } from './tags.ts';

export interface Model {
  vault: ReadonlySignal<VaultDoc | null>;
  pages: ReadonlySignal<ReadonlyMap<string, Page>>;
  /** The document that counts for each record, also for one that waits in the trash of its owner. */
  recordIds: ReadonlySignal<ReadonlyMap<string, string>>;
  files: ReadonlySignal<ReadonlyMap<string, VaultFile>>;
  folders: ReadonlySignal<ReadonlyMap<string, VaultFolder>>;
  /** Records that are there, but whose document nobody can make sense of. */
  unreadable: ReadonlySignal<readonly UnreadableRecord[]>;
  item(id: string): DriveItem | undefined;
  /**
   * Everything of one kind that is where it belongs, the oldest first. For documents that exist
   * once, the first one counts. Of folders and documents of records, and of manifests, those that
   * the fewest people can open come first.
   */
  items(kind: TagKind): readonly DriveItem[];
  system<T>(kind: 'access' | 'links' | 'score' | 'manifest'): ReadonlySignal<T | null>;
  /** Also true when neither `vault.json` nor the own manifest can tell. */
  locked: ReadonlySignal<boolean>;
}

export interface Page {
  id: string;
  doc: PageDoc;
  type: PageType | null;
  category: string;
  title: string;
  recordId: string;
  folderId: string | null;
  can: Capabilities;
  modifiedAt: string;
}

export interface VaultFile {
  id: string;
  item: DriveItem;
  pageId: string | null;
  folderId: string | null;
  entry: FileEntry | null;
  status: 'inbox' | 'filed';
  can: Capabilities;
}

export interface VaultFolder {
  id: string;
  name: string;
  pageId: string;
  order: number;
  slot: string | null;
  accountId: string | null;
  can: Capabilities;
}

export interface UnreadableRecord {
  id: string;
  category: string;
  /** As its folder is called in Drive. */
  name: string;
  /** The document itself. */
  item: DriveItem;
  link?: string;
}

interface Tagged {
  item: DriveItem;
  tags: Tags;
  doc: Json | undefined;
}

type SystemKind = Parameters<Model['system']>[0];

const NEVER_SET: Register<never> = { v: null, t: '', by: '' };

/** Documents only hold the registers that somebody has set, so readers get the rest from here. */
const BLANK_PAGE = {
  type: NEVER_SET,
  title: NEVER_SET,
  archived: NEVER_SET,
  notes: NEVER_SET,
  fields: {},
  connections: {},
  reminders: {},
  reminderState: {},
  files: {},
  removed: {},
  folders: {},
  order: {},
  accounts: {},
  accountNumbers: {},
};
const BLANK_VAULT = { name: NEVER_SET, folders: {}, order: {}, onboarding: {}, dismissed: {} };
const BLANK_SYSTEM: Record<SystemKind, object> = {
  access: { members: {} },
  links: { links: {} },
  score: { snapshots: {} },
  manifest: { items: {} },
};

/** The same on every device, whatever order the items arrived in. */
export function oldestFirst(a: DriveItem, b: DriveItem): number {
  return a.createdTime < b.createdTime || (a.createdTime === b.createdTime && a.id < b.id) ? -1 : 1;
}

/** Google does not tell this about everything. */
const audienceOf = ({ permissionIds }: DriveItem) => permissionIds?.length ?? Infinity;

const isListOf = (doc: unknown, memberId: string) =>
  (doc as ManifestDoc | undefined)?.memberId === memberId;

/** `me` is the member whose own manifest counts. */
export function createModel(items: Items, vaultId: string, me: string): Model {
  const tagged = computed(() => {
    const found = new Map<string, Tagged>();
    for (const { item, doc } of items.value.values()) {
      const tags = readTags(item.appProperties);
      if (tags?.vault === vaultId && !item.trashed) found.set(item.id, { item, tags, doc });
    }
    return found;
  });
  /** What an item is in, as far as this person can see it. */
  const around = ({ item }: Tagged) => tagged.value.get(item.parents?.[0] ?? '');

  /** The tag of the root names it. Without the tag it is the one directly in the root. */
  const vaultFile = computed((): Tagged | undefined => {
    const root = tagged.value.get(vaultId);
    if (!root) return undefined;
    const isIt = ({ tags }: Tagged) => tags.kind === 'vaultdoc';
    const known = tagged.value.get(root.tags.doc ?? '');
    if (root.tags.doc !== undefined) return known && isIt(known) ? known : undefined;
    return [...tagged.value.values()]
      .filter((one) => isIt(one) && around(one) === root)
      .toSorted((a, b) => oldestFirst(a.item, b.item))[0];
  });
  const vault = computed(() => {
    const doc = vaultFile.value?.doc;
    return doc === undefined ? null : { ...BLANK_VAULT, ...(doc as unknown as VaultDoc) };
  });

  const householdFolders = computed(() => live(vault.value?.folders ?? {}));

  /** What whoever manages the household has listed for this person. */
  const ownList = computed(() => {
    const [own] = [...tagged.value.values()]
      .filter((one) => one.tags.kind === 'manifest' && isListOf(one.doc, me))
      .toSorted(mostPrivateFirst);
    return own?.doc as unknown as ManifestDoc | undefined;
  });

  /**
   * Whoever can edit one shared item can also change its tags, its content and its age. So the tags
   * count only for an item that is where the household puts its kind, and where nobody else can
   * put one. A partial member sees none of these places, only what was shared with them.
   */
  function isInPlace(one: Tagged): boolean {
    const { item, tags } = one;
    const parent = around(one);
    const isInRoot = item.parents?.[0] === vaultId;
    const hasRoot = tagged.value.has(vaultId);
    const isIn = (key: string, { item: { parents = [] } }: Tagged) =>
      parents[0] !== undefined && parents[0] === householdFolders.value[key]?.v;
    switch (tags.kind) {
      case 'vault':
        return item.id === vaultId;
      case 'vaultdoc':
        return one === vaultFile.value;
      case 'inbox':
        return hasRoot && isInRoot;
      case 'category':
        return hasRoot ? isInRoot : ownList.value?.items?.[item.id]?.v?.kind === 'category';
      case 'system':
        return hasRoot && (isInRoot || isIn('system', one));
      case 'manifest':
        return !vault.value || isIn('system.access', one);
      case 'linkcopy': {
        if (!parent) return true;
        const folder = parent.tags.kind === 'linkcopy' && parent.tags.id === tags.id ? parent : one;
        return isIn('system.links', folder);
      }
      case 'file':
        return parent?.tags.kind !== 'system' && parent?.tags.kind !== 'linkcopy';
      case 'access':
      case 'links':
      case 'score':
        return isIn('system', one);
      case 'activity':
        return isIn('system.activity', one);
      case 'extraction':
        return isIn('system.inbox', one);
      case 'page':
      case 'record':
      case 'folder':
      case 'shortcut':
        return true;
    }
  }

  /** What is in its category or its record, before what only says that it is. */
  function isAtHome(one: Tagged): boolean {
    const parent = around(one)?.tags;
    if (one.tags.kind === 'page') return parent?.kind === 'category';
    return one.tags.kind !== 'record' || (parent?.kind === 'page' && parent.id === one.tags.id);
  }

  /**
   * For what only one of can count. Somebody could pass off an item that is shared with them as
   * another one and would then get what is written to it. More people can open that one, also when
   * it claims to be older.
   */
  function mostPrivateFirst(a: Tagged, b: Tagged): number {
    if (isAtHome(a) !== isAtHome(b)) return isAtHome(a) ? -1 : 1;
    const [ofA, ofB] = [audienceOf(a.item), audienceOf(b.item)];
    if (ofA !== ofB) return ofA < ofB ? -1 : 1;
    return oldestFirst(a.item, b.item);
  }

  const byKind = computed(() => {
    const kinds = new Map<TagKind, Tagged[]>();
    for (const one of tagged.value.values()) {
      if (!isInPlace(one)) continue;
      const same = kinds.get(one.tags.kind);
      if (same) same.push(one);
      else kinds.set(one.tags.kind, [one]);
    }
    for (const [kind, found] of kinds) {
      const isClaim = kind === 'page' || kind === 'record' || kind === 'manifest';
      found.sort(isClaim ? mostPrivateFirst : (a, b) => oldestFirst(a.item, b.item));
    }
    return kinds;
  });
  const all = (kind: TagKind) => byKind.value.get(kind) ?? [];

  /** The folder of each record. */
  const pageFolders = computed(() => {
    const found = new Map<string | undefined, string>();
    for (const { item, tags } of all('page')) {
      if (!found.has(tags.id)) found.set(tags.id, item.id);
    }
    return found;
  });

  /** With the pages that wait in the trash of their owner. */
  const everyPage = computed(() => {
    const pages = new Map<string, Page>();
    for (const { item, tags, doc: stored } of all('record')) {
      if (stored === undefined) continue;
      const doc = { ...BLANK_PAGE, ...(stored as unknown as PageDoc) };
      const id = doc.id ?? tags.id;
      if (id === undefined || pages.has(id)) continue;
      const folderId = pageFolders.value.get(id) ?? null;
      if (folderId !== null && item.parents?.[0] !== folderId) continue;
      const type = doc.type.v ?? tags.type ?? '';
      pages.set(id, {
        id,
        doc,
        type: pageType(type) ?? null,
        category: categoryOf(type)?.id ?? tags.cat ?? '',
        title: doc.title.v ?? '',
        recordId: item.id,
        folderId,
        can: item.capabilities,
        modifiedAt: item.modifiedTime,
      });
    }
    return pages;
  });

  const removed = computed(() => {
    const ids = new Set<string>();
    for (const { doc } of everyPage.value.values()) {
      for (const id of Object.keys(live(doc.removed))) ids.add(id);
    }
    return ids;
  });
  const isRemoved = (id: string | null) => id !== null && removed.value.has(id);

  const pages = computed(
    () => new Map([...everyPage.value].filter(([, { folderId }]) => !isRemoved(folderId))),
  );
  const unreadable = computed(() => {
    const found = new Map<string, UnreadableRecord>();
    for (const { item, tags, doc } of all('record')) {
      const id = tags.id ?? item.id;
      const folder = all('page').find((page) => page.tags.id === id)?.item;
      if (doc !== undefined || everyPage.value.has(id) || isRemoved(folder?.id ?? null)) continue;
      const link = (folder ?? item).webViewLink;
      const name = folder?.name ?? '';
      const record = {
        id,
        category: categoryOf(tags.type ?? '')?.id ?? tags.cat ?? '',
        name,
        item,
      };
      if (!found.has(id)) found.set(id, { ...record, ...(link !== undefined && { link }) });
    }
    return [...found.values()];
  });
  const isHidden = (pageId: string | null) =>
    pageId !== null && everyPage.value.has(pageId) && !pages.value.has(pageId);

  /** The record that a folder is in. Its tags only count while no folder can tell. */
  function pageAround(one: Tagged): string | null {
    const parent = around(one);
    const id = (parent ?? one).tags.id ?? null;
    if (parent?.tags.kind === 'folder') return pageAround(parent);
    if (!parent) return id !== null && pageFolders.value.has(id) ? null : id;
    return id !== null && pageFolders.value.get(id) === parent.item.id ? id : null;
  }

  const folders = computed(() => {
    const found = new Map<string, VaultFolder>();
    for (const one of all('folder')) {
      const { item, tags } = one;
      const pageId = pageAround(one);
      if (pageId === null || isHidden(pageId) || isRemoved(item.id)) continue;
      const doc = pages.value.get(pageId)?.doc;
      const entry = doc?.folders[item.id]?.v;
      found.set(item.id, {
        id: item.id,
        name: item.name,
        pageId,
        order: doc?.order[item.id]?.v ?? Number.MAX_SAFE_INTEGER,
        slot: entry?.slot ?? tags.slot ?? null,
        accountId: entry?.accountId ?? null,
        can: item.capabilities,
      });
    }
    return found;
  });

  /** The folder a file is in decides. Its tags do when this person cannot see that folder. */
  function place(one: Tagged): Pick<VaultFile, 'pageId' | 'folderId' | 'status'> {
    const { tags } = one;
    const parent = around(one);
    if (parent?.tags.kind === 'inbox') return { pageId: null, folderId: null, status: 'inbox' };
    if (parent?.tags.kind === 'page') {
      return { pageId: parent.tags.id ?? null, folderId: null, status: 'filed' };
    }
    const pageId = parent?.tags.kind === 'folder' ? pageAround(parent) : null;
    if (parent && pageId !== null) return { pageId, folderId: parent.item.id, status: 'filed' };
    const status = tags.status === 'filed' ? 'filed' : 'inbox';
    return { pageId: tags.id ?? null, folderId: null, status };
  }

  const files = computed(() => {
    const found = new Map<string, VaultFile>();
    for (const one of all('file')) {
      const { item, tags } = one;
      const at = place(one);
      if (tags.status === 'removed' || isRemoved(item.id)) continue;
      if (isHidden(at.pageId) || isRemoved(at.folderId)) continue;
      const register = at.pageId && pages.value.get(at.pageId)?.doc.files[item.id];
      const entry = (register && !register.del && register.v) || null;
      found.set(item.id, { id: item.id, item, ...at, entry, can: item.capabilities });
    }
    return found;
  });

  const system = new Map<SystemKind, ReadonlySignal<unknown>>();
  const readSystem = (kind: SystemKind) =>
    computed(() => {
      const mine = ({ doc }: Tagged) =>
        doc !== undefined && (kind !== 'manifest' || isListOf(doc, me));
      const doc = all(kind).find(mine)?.doc;
      return doc === undefined ? null : { ...BLANK_SYSTEM[kind], ...(doc as object) };
    });
  function systemDoc<T>(kind: SystemKind): ReadonlySignal<T | null> {
    let doc = system.get(kind);
    if (!doc) system.set(kind, (doc = readSystem(kind)));
    return doc as ReadonlySignal<T | null>;
  }

  return {
    vault,
    pages,
    recordIds: computed(
      () => new Map([...everyPage.value].map(([id, { recordId }]) => [id, recordId])),
    ),
    files,
    folders,
    unreadable,
    item: (id) => items.value.get(id)?.item,
    items: (kind) => all(kind).map(({ item }) => item),
    system: systemDoc,
    locked: computed(() => {
      if (isLocking(vault.value)) return true;
      const manifest = systemDoc<ManifestDoc>('manifest').value;
      if (vault.value) return manifest?.locked?.v === true;
      // Without a document that says they are off, a value could be written in plain text.
      return all('vaultdoc').length > 0 || manifest?.locked?.v !== false;
    }),
  };
}
