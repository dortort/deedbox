import { createHash, randomBytes } from 'node:crypto';
import type { FakeFile } from './index.ts';
import { DEFAULT_APP, type User } from './call.ts';

export const FOLDER = 'application/vnd.google-apps.folder';
export const SHORTCUT = 'application/vnd.google-apps.shortcut';
export const ANYONE = 'anyoneWithLink';

const DAY = 86_400_000;
const REVISION_LIFE = 30 * DAY;
const REVISION_COUNT = 100;

export type Role = 'reader' | 'commenter' | 'writer' | 'fileOrganizer' | 'organizer' | 'owner';
const ROLES: Role[] = ['reader', 'commenter', 'writer', 'fileOrganizer', 'organizer', 'owner'];
export const isRole = (v: unknown): v is Role => ROLES.includes(v as Role);
export const atLeast = (role: Role | null | undefined, least: Role) =>
  role != null && ROLES.indexOf(role) >= ROLES.indexOf(least);

export interface Grant {
  type: 'user' | 'anyone';
  role: Role;
  email?: string;
  expires?: number;
  allowFileDiscovery?: boolean;
}

export interface Access {
  grant: Grant;
  role: Role;
  /** Set when a limited-access folder hides its contents from someone who has the parent. */
  metadataOnly: boolean;
  details: { role: Role; member: boolean; from: string | null }[];
}

export interface Revision {
  id: string;
  bytes: Uint8Array<ArrayBuffer>;
  mimeType: string;
  modified: number;
  /** When newer content came. Google counts the 30 days from here, not from `modified`. */
  replaced?: number;
  by: User;
  keepForever: boolean;
  md5: string;
  sha256: string;
}

export interface SharedDrive {
  root: Item;
  name: string;
  domain: string;
  created: number;
  restrictions: {
    domainUsersOnly: boolean;
    driveMembersOnly: boolean;
    sharingFoldersRequiresOrganizerPermission: boolean;
  };
}

export const newId = (prefix = '1') => prefix + randomBytes(24).toString('base64url');
const digest = (kind: string, bytes: Uint8Array) => createHash(kind).update(bytes).digest('hex');
export const domainOf = (email: string) => email.slice(email.lastIndexOf('@') + 1);

export class Item implements FakeFile {
  id: string;
  name: string;
  mimeType: string;
  description: string | null = null;
  originalFilename: string | null = null;
  parent: Item | null = null;
  kind: 'item' | 'root' | 'drive' = 'item';
  space: 'drive' | 'appDataFolder' = 'drive';
  owner: string | null = null;
  driveId: string | null = null;
  properties: Record<string, string> = {};
  /** By app. */
  tags = new Map<string, Record<string, string>>();
  created: number;
  modified: number;
  modifiedBy: User | null = null;
  explicitlyTrashed = false;
  limited = false;
  writersCanShare = true;
  shortcutTarget: string | null = null;
  grants = new Map<string, Grant>();
  revisions: Revision[] = [];
  /** `<user> <app>` pairs that hold a drive.file grant. */
  apps = new Set<string>();
  /** People who opened the item, which puts a shared-drive item in their own collection. */
  openedBy = new Set<string>();
  version = 1;

  constructor(o: { id: string; name: string; mimeType: string; now: number }) {
    this.id = o.id;
    this.name = o.name;
    this.mimeType = o.mimeType;
    this.created = o.now;
    this.modified = o.now;
  }

  get parents(): string[] {
    return this.parent ? [this.parent.id] : [];
  }

  get appProperties(): Record<string, string> {
    return { ...this.tags.get(DEFAULT_APP) };
  }

  get trashed(): boolean {
    return this.explicitlyTrashed || (this.parent?.trashed ?? false);
  }

  get head(): Revision | null {
    return this.revisions.at(-1) ?? null;
  }

  get headRevisionId(): string | null {
    return this.head?.id ?? null;
  }

  get content(): Uint8Array<ArrayBuffer> {
    return this.head?.bytes ?? new Uint8Array();
  }

  get binary(): boolean {
    return this.mimeType !== FOLDER && this.mimeType !== SHORTCUT;
  }

  within(ancestor: Item): boolean {
    return this === ancestor || (this.parent?.within(ancestor) ?? false);
  }
}

interface LogEntry {
  time: number;
  item?: Item;
  drive?: string;
}

/** Items, who may reach them, and the change logs that follow from both. */
export class DriveTree {
  now: () => number;
  items = new Map<string, Item>();
  /** Deleted items. Their IDs stay taken, and the change feed still names them. */
  graves = new Map<string, Item>();
  roots = new Map<string, Item>();
  drives = new Map<string, SharedDrive>();
  #logs = new Map<string, LogEntry[]>();

  constructor(now: () => number) {
    this.now = now;
  }

  find(id: string): Item | undefined {
    return this.items.get(id) ?? this.drives.get(id)?.root ?? this.#rootById(id);
  }

  #rootById(id: string): Item | undefined {
    return [...this.roots.values()].find((root) => root.id === id);
  }

  /** The My Drive root, or the hidden root of one app's data. */
  root(user: User, app?: string): Item {
    const key = app === undefined ? user.permissionId : `${user.permissionId} ${app}`;
    let root = this.roots.get(key);
    if (!root) {
      root = new Item({
        id: newId(app === undefined ? '0A' : '1a'),
        name: app === undefined ? 'My Drive' : 'Application Data',
        mimeType: FOLDER,
        now: this.now(),
      });
      root.kind = 'root';
      root.owner = user.permissionId;
      root.grants.set(user.permissionId, { type: 'user', role: 'owner', email: user.email });
      if (app !== undefined) root.space = 'appDataFolder';
      this.roots.set(key, root);
    }
    return root;
  }

  subtree(top: Item): Item[] {
    const below = [...this.items.values()].filter((item) => item !== top && item.within(top));
    return [top, ...below];
  }

  access(item: Item): Map<string, Access> {
    const out = new Map<string, Access>();
    const { parent } = item;
    if (parent && parent.kind !== 'root') {
      for (const [id, up] of this.access(parent)) {
        if (up.metadataOnly || id === item.owner) continue;
        const role = up.role === 'owner' ? 'writer' : up.role;
        const metadataOnly = item.limited && role !== 'organizer';
        out.set(id, {
          grant: up.grant,
          role: metadataOnly ? 'reader' : role,
          metadataOnly,
          details: up.details.map((d) => ({
            role: d.role === 'owner' ? 'writer' : d.role,
            member: d.member,
            from: d.from ?? parent.id,
          })),
        });
      }
    }
    const drive = item.driveId === null ? undefined : this.drives.get(item.driveId);
    for (const [id, grant] of item.grants) {
      if (drive?.restrictions.driveMembersOnly && !drive.root.grants.has(id)) continue;
      const up = out.get(id);
      const detail = { role: grant.role, member: item.kind === 'drive', from: null };
      const wider = up && !up.metadataOnly && atLeast(up.role, grant.role);
      out.set(id, {
        grant,
        role: wider ? up.role : grant.role,
        metadataOnly: false,
        details: [...(up?.details ?? []), detail],
      });
    }
    return out;
  }

  /** Being named counts, and so does holding the link. */
  reach(user: User | null, item: Item): { role: Role; metadataOnly: boolean } | null {
    const access = this.access(item);
    const named = user ? access.get(user.permissionId) : undefined;
    const link = access.get(ANYONE);
    if (link && (!named || named.metadataOnly || atLeast(link.role, named.role))) return link;
    return named ?? null;
  }

  isMember(user: User | null, driveId: string): boolean {
    return user !== null && (this.drives.get(driveId)?.root.grants.has(user.permissionId) ?? false);
  }

  log(key: string): LogEntry[] {
    let log = this.#logs.get(key);
    if (!log) this.#logs.set(key, (log = []));
    return log;
  }

  /** Members follow the drive's log. Everybody else who is named follows their own. */
  #logsOf(item: Item): Set<string> {
    if (!this.find(item.id)) return new Set();
    const out = new Set<string>();
    if (item.driveId !== null) out.add(item.driveId);
    for (const id of this.access(item).keys()) {
      const member = item.driveId !== null && this.drives.get(item.driveId)?.root.grants.has(id);
      if (id !== ANYONE && !member) out.add(id);
    }
    return out;
  }

  /** Runs `change` and logs each item for everyone who could reach it before or after. */
  mutate<T>(items: Item[], change: () => T): T {
    const before = items.map((item) => this.#logsOf(item));
    const result = change();
    items.forEach((item, i) => {
      item.version += 1;
      if (item.kind !== 'item') return;
      for (const key of new Set([...before[i]!, ...this.#logsOf(item)])) {
        this.log(key).push({ time: this.now(), item });
      }
    });
    return result;
  }

  setGrant(item: Item, id: string, grant: Grant | null): void {
    this.mutate(this.subtree(item), () => {
      if (grant) {
        item.grants.set(id, grant);
        return;
      }
      item.grants.delete(id);
      if (item.kind === 'drive') {
        // Leaving a shared drive also ends what was shared directly inside it.
        for (const child of this.subtree(item)) child.grants.delete(id);
      }
    });
    if (item.kind === 'drive') this.log(id).push({ time: this.now(), drive: item.id });
  }

  /** Expired grants and revisions go, as if Google had just swept them. */
  sweep(): void {
    const now = this.now();
    for (const item of [...this.items.values(), ...[...this.drives.values()].map((d) => d.root)]) {
      for (const [id, grant] of item.grants) {
        if (grant.expires !== undefined && grant.expires <= now) this.setGrant(item, id, null);
      }
      let spare = item.revisions.filter((r) => !r.keepForever).length - REVISION_COUNT;
      item.revisions = item.revisions.filter(
        (r) =>
          r === item.head ||
          r.keepForever ||
          (spare-- <= 0 && now - (r.replaced ?? now) < REVISION_LIFE),
      );
    }
  }

  addRevision(
    item: Item,
    by: User,
    media: { type: string; bytes: Uint8Array<ArrayBuffer> },
    keepForever: boolean,
  ): void {
    item.mimeType = media.type;
    if (item.head) item.head.replaced = this.now();
    item.revisions.push({
      id: newId('0B'),
      bytes: media.bytes,
      mimeType: media.type,
      modified: this.now(),
      by,
      keepForever,
      md5: digest('md5', media.bytes),
      sha256: digest('sha256', media.bytes),
    });
  }

  touch(item: Item, by: User): void {
    item.modified = this.now();
    item.modifiedBy = by;
  }

  /** Removes a tree. What other people own in it moves to their own My Drive. */
  destroy(top: Item): void {
    const all = this.subtree(top);
    const gone = top.driveId === null ? all.filter((item) => item.owner === top.owner) : all;
    this.mutate(all, () => {
      for (const item of gone) {
        this.items.delete(item.id);
        this.graves.set(item.id, item);
      }
      for (const item of all) {
        if (!gone.includes(item) && item.parent && gone.includes(item.parent)) {
          item.parent = this.roots.get(item.owner ?? '') ?? null;
        }
      }
    });
  }
}
