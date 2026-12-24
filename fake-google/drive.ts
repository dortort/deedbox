import type { SentMail } from './index.ts';
import {
  Pager,
  flag,
  hasScope,
  signedIn,
  unmodelled,
  type Answer,
  type Call,
  type Caller,
  type Media,
  type User,
} from './call.ts';
import {
  ANYONE,
  DriveTree,
  FOLDER,
  Item,
  SHORTCUT,
  atLeast,
  domainOf,
  isRole,
  newId,
  type Access,
  type Grant,
  type Revision,
  type Role,
  type SharedDrive,
} from './driveTree.ts';
import { ApiError, UnmodelledError, invalid } from './errors.ts';
import { parseQuery, type Searchable } from './query.ts';
import { isObject, type Json, type JsonObject } from './schema.ts';

const YEAR = 366 * 86_400_000;
const KEPT_REVISIONS = 200;

const notFound = (id: string) =>
  new ApiError(404, 'notFound', `File not found: ${id}.`, {
    location: 'fileId',
    locationType: 'parameter',
  });
const forbidden = (id: string) =>
  new ApiError(
    403,
    'insufficientFilePermissions',
    `The user does not have sufficient permissions for file ${id}.`,
  );
const badSharing = (message: string) =>
  new ApiError(400, 'invalidSharingRequest', `Bad Request. User message: "${message}"`);

const iso = (ms: number) => new Date(ms).toISOString();
const list = (v: string | null) => (v ? v.split(',').map((s) => s.trim()) : []);
const drop = (o: Record<string, Json | undefined>): JsonObject =>
  Object.fromEntries(Object.entries(o).filter((e): e is [string, Json] => e[1] !== undefined));

/** Creates or changes an item once the bytes, if any, have arrived. */
type Commit = (media: Media | null) => JsonObject;

export interface People {
  byEmail(email: string): User | undefined;
  byId(permissionId: string): User | undefined;
  /** Also for an address without an account, which can be invited all the same. */
  idOf(email: string): string;
}

export class Drive {
  tree: DriveTree;
  outbox: SentMail[];
  people: People;
  #ids = new Map<string, { space: string; type: string }>();
  #requestIds = new Set<string>();
  #pager = new Pager();

  constructor(tree: DriveTree, people: People, outbox: SentMail[]) {
    this.tree = tree;
    this.people = people;
    this.outbox = outbox;
  }

  /** `fields` when the request names none. */
  static readonly DEFAULT_FIELDS: Record<string, string> = {
    'changes.list':
      'kind,nextPageToken,newStartPageToken,changes(kind,changeType,time,removed,fileId,driveId,file(kind,id,name,mimeType))',
    'drives.create': 'kind,id,name',
    'drives.get': 'kind,id,name',
    'drives.list': 'kind,nextPageToken,drives(kind,id,name)',
    'drives.update': 'kind,id,name',
    'files.copy': 'kind,id,name,mimeType',
    'files.create': 'kind,id,name,mimeType',
    'files.get': 'kind,id,name,mimeType',
    'files.list': 'kind,nextPageToken,incompleteSearch,files(kind,id,name,mimeType)',
    'files.update': 'kind,id,name,mimeType',
    'permissions.create': 'kind,id,type,role',
    'permissions.get': 'kind,id,type,role',
    'permissions.list': 'kind,nextPageToken,permissions(kind,id,type,role)',
    'permissions.update': 'kind,id,type,role',
    'revisions.get': 'kind,id,mimeType,modifiedTime',
    'revisions.list': 'kind,nextPageToken,revisions(kind,id,mimeType,modifiedTime)',
    'revisions.update': 'kind,id,mimeType,modifiedTime',
  };

  call(id: string, call: Call, media: Media | null): Answer {
    switch (id) {
      case 'about.get':
        return this.#about(call);
      case 'changes.getStartPageToken':
        return this.#startPageToken(call);
      case 'changes.list':
        return this.#changes(call);
      case 'drives.create':
        return this.#createDrive(call);
      case 'drives.delete':
        return this.#deleteDrive(call);
      case 'drives.get':
        return this.#driveResource(this.#drive(call, 'reader'));
      case 'drives.list':
        return this.#listDrives(call);
      case 'drives.update':
        return this.#updateDrive(call);
      case 'files.copy':
        return this.#copy(call);
      case 'files.create':
      case 'files.update':
        return this.prepare(id, call)(media);
      case 'files.delete':
        return this.#delete(call);
      case 'files.generateIds':
        return this.#generateIds(call);
      case 'files.get':
        return this.#get(call);
      case 'files.list':
        return this.#list(call);
      case 'permissions.create':
        return this.#share(call);
      case 'permissions.delete':
        return this.#unshare(call);
      case 'permissions.get':
        return this.#getPermission(call);
      case 'permissions.list':
        return this.#listPermissions(call);
      case 'permissions.update':
        return this.#updatePermission(call);
      case 'revisions.delete':
        return this.#deleteRevision(call);
      case 'revisions.get':
        return this.#getRevision(call);
      case 'revisions.list':
        return this.#listRevisions(call);
      case 'revisions.update':
        return this.#updateRevision(call);
      default:
        return unmodelled(`drive.${id}`);
    }
  }

  /** Checks everything that does not need the bytes. A resumable upload does this at its start too. */
  prepare(id: string, call: Call): Commit {
    return id === 'files.create' ? this.#create(call) : this.#update(call);
  }

  // Reaching items

  grant(user: User, app: string, id: string): void {
    const item = this.tree.find(id);
    if (!item || !this.tree.reach(user, item)) {
      throw new UnmodelledError(`${user.email} cannot grant ${id}, which they cannot open`);
    }
    item.apps.add(`${user.permissionId} ${app}`);
    item.openedBy.add(user.permissionId);
  }

  /** The app side of access: a drive.file grant, or a scope that covers everything the person has. */
  #authorised(caller: Caller, item: Item): boolean {
    const granted = item.apps.has(`${caller.user?.permissionId} ${caller.app}`);
    if (item.space === 'appDataFolder') return granted && hasScope(caller, 'drive.appdata');
    if (!caller.user || hasScope(caller, 'drive') || hasScope(caller, 'drive.readonly'))
      return true;
    return granted && hasScope(caller, 'drive.file');
  }

  #visible(caller: Caller, item: Item): boolean {
    return this.#authorised(caller, item) && this.tree.reach(caller.user, item) !== null;
  }

  #find(call: Call, id: string, use: 'read' | 'write' = 'read', anyDrive = false): Item {
    const { caller } = call;
    if (id === 'appDataFolder') return this.#appData(caller);
    if (id === 'root') return this.tree.root(signedIn(caller));
    const item = this.tree.find(id);
    if (!item || !this.tree.reach(caller.user, item)) throw notFound(id);
    if (item.driveId !== null && !anyDrive && !flag(call, 'supportsAllDrives')) throw notFound(id);
    if (!this.#authorised(caller, item)) {
      if (use === 'read' || item.space === 'appDataFolder') throw notFound(id);
      throw new ApiError(
        403,
        'appNotAuthorizedToFile',
        `The user has not granted the app ${caller.app} write access to the file ${id}.`,
      );
    }
    return item;
  }

  #appData(caller: Caller): Item {
    if (!hasScope(caller, 'drive.appdata')) {
      throw new ApiError(
        403,
        'insufficientScopes',
        'The granted scopes do not allow use of the Application Data folder.',
      );
    }
    return this.tree.root(signedIn(caller), caller.app);
  }

  #role(caller: Caller, item: Item): Role | null {
    const reach = this.tree.reach(caller.user, item);
    return reach && !reach.metadataOnly ? reach.role : null;
  }

  #need(caller: Caller, item: Item, role: Role): User {
    const user = signedIn(caller);
    if (!atLeast(this.#role(caller, item), role)) throw forbidden(item.id);
    return user;
  }

  #parentFor(call: Call, id: string): Item {
    const user = signedIn(call.caller);
    const parent = this.#find(call, id);
    if (parent.mimeType !== FOLDER) {
      throw new ApiError(403, 'parentNotAFolder', 'The specified parent is not a folder.');
    }
    if (parent.kind !== 'root') this.#need(call.caller, parent, 'writer');
    if (parent.kind === 'root' && parent.owner !== user.permissionId) throw forbidden(id);
    return parent;
  }

  // Resources

  #user(user: User, caller: Caller): JsonObject {
    return {
      kind: 'drive#user',
      displayName: user.name,
      me: user.permissionId === caller.user?.permissionId,
      permissionId: user.permissionId,
      emailAddress: user.email,
      photoLink: `https://lh3.googleusercontent.com/a/${user.permissionId}=s64`,
    };
  }

  #capabilities(caller: Caller, item: Item): Record<string, boolean> {
    const role = this.#role(caller, item);
    const has = (least: Role) => caller.user !== null && atLeast(role, least);
    const shared = item.driveId !== null;
    const folder = item.mimeType === FOLDER;
    const fixed = item.kind !== 'item';
    const owner = role === 'owner';
    const edit = has('writer');
    const trash = !fixed && (shared ? has('fileOrganizer') : owner);
    const limit =
      folder && !fixed && (shared ? has('organizer') : owner || (edit && item.writersCanShare));
    return {
      canAddChildren: folder && edit,
      canCopy: caller.user !== null && role !== null && !folder,
      canDelete: !fixed && (shared ? this.#organises(caller, item) : owner),
      canDisableInheritedPermissions: limit && !item.limited,
      canDownload: role !== null && item.binary,
      canEdit: edit,
      canEnableInheritedPermissions: limit && item.limited,
      canListChildren: folder && role !== null,
      canModifyContent: edit,
      canMoveItemOutOfDrive: !fixed && (shared ? this.#organises(caller, item) : owner),
      canMoveItemWithinDrive: !fixed && (shared ? has('fileOrganizer') : edit),
      canReadRevisions: edit && item.binary,
      canRename: edit,
      canShare: this.#canShare(caller, item),
      canTrash: trash,
      canUntrash: trash,
    };
  }

  /** Deleting in a shared drive needs the role on the parent, not on the item. */
  #organises(caller: Caller, item: Item): boolean {
    return item.parent !== null && this.#role(caller, item.parent) === 'organizer';
  }

  #canShare(caller: Caller, item: Item): boolean {
    const role = caller.user ? this.#role(caller, item) : null;
    // A shortcut has no sharing of its own. It follows its folder.
    if (item.kind === 'root' || item.mimeType === SHORTCUT) return false;
    if (item.kind === 'drive') return role === 'organizer';
    if (item.driveId === null)
      return role === 'owner' || (role === 'writer' && item.writersCanShare);
    if (item.mimeType !== FOLDER) return atLeast(role, 'writer');
    const strict = this.tree.drives.get(item.driveId)?.restrictions;
    return atLeast(
      role,
      strict?.sharingFoldersRequiresOrganizerPermission ? 'organizer' : 'fileOrganizer',
    );
  }

  file(caller: Caller, item: Item): JsonObject {
    const access = this.tree.access(item);
    const capabilities = this.#capabilities(caller, item);
    const mine = item.driveId === null;
    const { head, parent } = item;
    const owner = item.owner === null ? undefined : this.people.byId(item.owner);
    const link = item.mimeType === FOLDER ? 'drive/folders/' : 'file/d/';
    const pictured = /^image\/|^application\/pdf$/.test(item.mimeType);
    const target = item.shortcutTarget === null ? null : this.tree.find(item.shortcutTarget);
    return drop({
      kind: 'drive#file',
      id: item.id,
      name: item.name,
      mimeType: item.mimeType,
      description: item.description ?? undefined,
      originalFilename: item.binary ? (item.originalFilename ?? item.name) : undefined,
      parents: parent && this.tree.reach(caller.user, parent) ? [parent.id] : undefined,
      properties: Object.keys(item.properties).length > 0 ? item.properties : undefined,
      appProperties: caller.user ? item.tags.get(caller.app) : undefined,
      size: head ? String(head.bytes.length) : undefined,
      md5Checksum: head?.md5,
      sha256Checksum: head?.sha256,
      headRevisionId: head?.id,
      version: String(item.version),
      createdTime: iso(item.created),
      modifiedTime: iso(item.modified),
      trashed: item.trashed,
      explicitlyTrashed: item.explicitlyTrashed,
      ownedByMe: mine ? item.owner === caller.user?.permissionId : undefined,
      owners: mine && owner ? [this.#user(owner, caller)] : undefined,
      lastModifyingUser: item.modifiedBy ? this.#user(item.modifiedBy, caller) : undefined,
      driveId: item.driveId ?? undefined,
      webViewLink: `https://drive.google.com/${link}${item.id}${item.binary ? '/view' : ''}?usp=drivesdk`,
      webContentLink: item.binary
        ? `https://drive.google.com/uc?id=${item.id}&export=download`
        : undefined,
      hasThumbnail: pictured,
      thumbnailLink: pictured
        ? `https://lh3.googleusercontent.com/drive-storage/${item.id}=s220`
        : undefined,
      shortcutDetails:
        item.shortcutTarget === null
          ? undefined
          : drop({ targetId: item.shortcutTarget, targetMimeType: target?.mimeType }),
      capabilities,
      // Only people who can edit may read who else has access.
      permissionIds: capabilities['canEdit'] ? [...access.keys()] : undefined,
      permissions:
        capabilities['canShare'] && mine
          ? [...access].map(([id, a]) => this.#permission(item, id, a))
          : undefined,
      hasAugmentedPermissions: mine ? undefined : item.kind === 'item' && item.grants.size > 0,
      inheritedPermissionsDisabled: item.limited,
      isAppAuthorized: item.apps.has(`${caller.user?.permissionId} ${caller.app}`),
      shared: mine ? access.size > 1 : undefined,
      writersCanShare: mine ? item.writersCanShare : undefined,
      spaces: [item.space],
    });
  }

  #permission(item: Item, id: string, access: Access): JsonObject {
    const { grant } = access;
    return drop({
      kind: 'drive#permission',
      id,
      type: grant.type,
      role: access.role,
      emailAddress: grant.email,
      displayName: grant.email && (this.people.byEmail(grant.email)?.name ?? grant.email),
      expirationTime: grant.expires === undefined ? undefined : iso(grant.expires),
      allowFileDiscovery: grant.type === 'anyone' ? (grant.allowFileDiscovery ?? false) : undefined,
      view: access.metadataOnly ? 'metadata' : undefined,
      inheritedPermissionsDisabled: item.limited || undefined,
      permissionDetails: access.details.map((d) =>
        drop({
          permissionType: d.member ? 'member' : 'file',
          role: d.role,
          inherited: d.from !== null,
          inheritedFrom: d.from ?? undefined,
        }),
      ),
    });
  }

  // about, IDs

  #about(call: Call): JsonObject {
    if (!call.query.has('fields')) {
      throw new ApiError(400, 'required', "The 'fields' parameter is required for this method.", {
        location: 'fields',
        locationType: 'parameter',
      });
    }
    const user = signedIn(call.caller);
    let usage = 0;
    let trash = 0;
    for (const item of this.tree.items.values()) {
      if (item.owner !== user.permissionId) continue;
      const bytes = item.revisions
        .filter((r) => r === item.head || r.keepForever)
        .reduce((sum, r) => sum + r.bytes.length, 0);
      usage += bytes;
      if (item.trashed) trash += bytes;
    }
    return {
      kind: 'drive#about',
      user: this.#user(user, call.caller),
      storageQuota: {
        limit: String(15 * 1024 ** 3),
        usage: String(usage),
        usageInDrive: String(usage),
        usageInDriveTrash: String(trash),
      },
      canCreateDrives: user.canCreateDrives,
    };
  }

  #generateIds(call: Call): JsonObject {
    const count = Number(call.query.get('count') ?? 10);
    const space = call.query.get('space') ?? 'drive';
    const type = call.query.get('type') ?? 'files';
    if (count < 1 || count > 1000) throw invalid(`Invalid value '${count}' for count.`, 'count');
    if (!['drive', 'appDataFolder'].includes(space)) throw invalid('Invalid Value', 'space');
    if (!['files', 'shortcuts'].includes(type)) throw invalid('Invalid Value', 'type');
    if (space === 'appDataFolder') this.#appData(call.caller);
    const ids = Array.from({ length: count }, () => newId());
    for (const id of ids) this.#ids.set(id, { space, type });
    return { kind: 'drive#generatedIds', space, ids };
  }

  #claim(asked: Json | undefined, item: { space: string; type: string }): string {
    if (asked === undefined || asked === null) return newId();
    const id = asked as string;
    const generated = this.#ids.get(id);
    if (generated?.space !== item.space || generated.type !== item.type) {
      throw invalid('The provided file ID is not usable.', 'file.id');
    }
    if (this.tree.items.has(id) || this.tree.graves.has(id)) {
      throw new ApiError(409, 'fileIdInUse', 'A file already exists with the provided ID.');
    }
    return id;
  }

  // Writing files

  #writable(body: JsonObject, ...names: string[]): void {
    for (const name of Object.keys(body)) {
      if (names.includes(name)) continue;
      throw new ApiError(
        403,
        'fieldNotWritable',
        name === 'parents'
          ? 'The parents field is not directly writable in update requests. Use the addParents and removeParents parameters instead.'
          : `The resource body includes fields which are not directly writable: ${name}.`,
      );
    }
  }

  #tags(old: Record<string, string>, change: Json | undefined): Record<string, string> {
    if (!isObject(change)) return old;
    const next = { ...old };
    for (const [key, value] of Object.entries(change as Record<string, string | null>)) {
      if (value === null) {
        delete next[key];
        continue;
      }
      if (Buffer.byteLength(key + value) > 124) {
        throw invalid('Property keys and values must be at most 124 bytes together.');
      }
      next[key] = value;
    }
    if (Object.keys(next).length > 30) {
      throw invalid('An app can set at most 30 properties on a file.');
    }
    return next;
  }

  #create(call: Call): Commit {
    const { body, caller } = call;
    const user = signedIn(caller);
    this.#writable(
      body,
      'appProperties',
      'createdTime',
      'description',
      'id',
      'mimeType',
      'modifiedTime',
      'name',
      'originalFilename',
      'parents',
      'properties',
      'shortcutDetails',
      'writersCanShare',
    );
    const parents = (body['parents'] ?? []) as string[];
    if (parents.length > 1) throw invalid('A file can have one parent only.', 'file.parents');
    const parent = this.#parentFor(call, parents[0] ?? 'root');
    if (parent.driveId !== null && !flag(call, 'supportsAllDrives')) throw notFound(parent.id);
    const mimeType = body['mimeType'] as string | undefined;
    const target = this.#shortcutTarget(call, mimeType);
    if (mimeType?.startsWith('application/vnd.google-apps.') && mimeType !== FOLDER && !target) {
      unmodelled(`files.create with the type ${mimeType}`);
    }
    const type = target ? 'shortcuts' : 'files';
    const id = this.#claim(body['id'], { space: parent.space, type });
    const tags = this.#tags({}, body['appProperties']);
    const properties = this.#tags({}, body['properties']);

    return (media) => {
      const now = this.tree.now();
      const item = new Item({
        id,
        name: (body['name'] as string | undefined) ?? 'Untitled',
        mimeType: mimeType ?? media?.type ?? 'application/octet-stream',
        now,
      });
      item.description = (body['description'] as string | undefined) ?? null;
      item.properties = properties;
      item.shortcutTarget = target;
      if (Object.keys(tags).length > 0) item.tags.set(caller.app, tags);
      if (body['writersCanShare'] === false) item.writersCanShare = false;
      this.#place(item, parent, user);
      if (item.binary) {
        item.originalFilename = (body['originalFilename'] as string | undefined) ?? item.name;
        this.tree.addRevision(
          item,
          user,
          { type: item.mimeType, bytes: media?.bytes ?? new Uint8Array() },
          flag(call, 'keepRevisionForever'),
        );
      } else if (media) {
        throw invalid('Folders and shortcuts have no content.');
      }
      this.tree.touch(item, user);
      if (body['createdTime']) item.created = Date.parse(body['createdTime'] as string);
      if (body['modifiedTime']) item.modified = Date.parse(body['modifiedTime'] as string);
      this.#add(item, user, caller.app);
      return this.file(caller, item);
    };
  }

  #shortcutTarget(call: Call, mimeType: string | undefined): string | null {
    const details = call.body['shortcutDetails'];
    if (mimeType !== SHORTCUT) {
      if (details !== undefined) throw invalid('Only a shortcut has shortcutDetails.');
      return null;
    }
    const id = isObject(details) ? details['targetId'] : undefined;
    if (typeof id !== 'string') throw invalid('A shortcut needs a target.', 'targetId');
    if (this.#find(call, id).mimeType === SHORTCUT) {
      throw invalid('A shortcut cannot point to a shortcut.', 'targetId');
    }
    return id;
  }

  #place(item: Item, parent: Item, user: User): void {
    item.parent = parent;
    item.space = parent.space;
    item.driveId = parent.driveId;
    if (parent.driveId !== null) return;
    item.owner = user.permissionId;
    item.grants.set(user.permissionId, { type: 'user', role: 'owner', email: user.email });
  }

  #add(item: Item, user: User, app: string): void {
    item.apps.add(`${user.permissionId} ${app}`);
    item.openedBy.add(user.permissionId);
    this.tree.mutate([item], () => this.tree.items.set(item.id, item));
  }

  #update(call: Call): Commit {
    const { body, caller, query } = call;
    const item = this.#find(call, call.path['fileId']!, 'write');
    this.#writable(
      body,
      'appProperties',
      'createdTime',
      'description',
      'inheritedPermissionsDisabled',
      'mimeType',
      'modifiedTime',
      'name',
      'originalFilename',
      'properties',
      'trashed',
      'writersCanShare',
    );
    const add = list(query.get('addParents'));
    const remove = list(query.get('removeParents')).map((id) =>
      id === 'root' ? this.tree.root(signedIn(caller)).id : id,
    );
    const { trashed, inheritedPermissionsDisabled: limited, ...rest } = body;
    const edits = Object.keys(rest).length > 0;
    const can = this.#capabilities(caller, item);
    const need = (name: string) => {
      if (!can[name]) throw forbidden(item.id);
    };
    if (item.kind !== 'item') throw forbidden(item.id);
    if (trashed !== undefined) {
      if (item.space === 'appDataFolder') throw this.#appDataError();
      need('canTrash');
    }
    if (edits || (trashed === undefined && limited === undefined)) need('canEdit');
    if (limited !== undefined && limited !== item.limited) {
      if (item.mimeType !== FOLDER) throw invalid('Limited access is for folders only.');
      need(limited ? 'canDisableInheritedPermissions' : 'canEnableInheritedPermissions');
    }
    const parent = this.#move(call, item, add, remove);
    const tags = this.#tags(item.tags.get(caller.app) ?? {}, body['appProperties']);
    const properties = this.#tags(item.properties, body['properties']);
    const user = signedIn(caller);

    return (media) => {
      if (media) {
        need('canModifyContent');
        if (!item.binary) throw invalid('Folders and shortcuts have no content.');
      } else if (body['mimeType'] !== undefined && body['mimeType'] !== item.mimeType) {
        throw new ApiError(
          403,
          'fieldNotWritable',
          'The MIME type cannot be changed unless a new revision is uploaded.',
        );
      }
      const wide = parent || trashed !== undefined || limited !== undefined;
      this.tree.mutate(wide ? this.tree.subtree(item) : [item], () => {
        if (parent) this.#rehome(item, parent, user);
        if (trashed !== undefined) item.explicitlyTrashed = trashed === true;
        if (limited !== undefined) item.limited = limited === true;
        if (body['name'] !== undefined) item.name = body['name'] as string;
        if (body['description'] !== undefined) item.description = body['description'] as string;
        if (body['originalFilename'] !== undefined) {
          item.originalFilename = body['originalFilename'] as string;
        }
        if (body['writersCanShare'] !== undefined) {
          item.writersCanShare = body['writersCanShare'] === true;
        }
        item.tags.set(caller.app, tags);
        item.properties = properties;
        if (media) {
          const type = (body['mimeType'] as string | undefined) ?? media.type;
          const keep = flag(call, 'keepRevisionForever');
          this.tree.addRevision(item, user, { type, bytes: media.bytes }, keep);
        }
        if (media || edits) this.tree.touch(item, user);
        if (body['createdTime']) item.created = Date.parse(body['createdTime'] as string);
        if (body['modifiedTime']) item.modified = Date.parse(body['modifiedTime'] as string);
      });
      return this.file(caller, item);
    };
  }

  #appDataError(): ApiError {
    return new ApiError(
      403,
      'notSupportedForAppDataFolderFiles',
      'This method is not supported for files within the Application Data folder.',
    );
  }

  /** Checks a move and returns the new parent, or null when the item stays. */
  #move(call: Call, item: Item, add: string[], remove: string[]): Item | null {
    if (add.length === 0 && remove.length === 0) return null;
    const { caller } = call;
    const current = item.parent!;
    if (item.space === 'appDataFolder') throw this.#appDataError();
    if (remove.some((id) => id !== current.id)) throw notFound(remove.join());
    if (add.length > 1 || (add.length === 1 && remove.length === 0)) {
      if (add.includes(current.id)) {
        throw new ApiError(400, 'badRequest', 'The file already has this parent.');
      }
      throw item.driveId === null
        ? new ApiError(
            403,
            'cannotAddParent',
            'Increasing the number of parents is not allowed for this item.',
          )
        : new ApiError(
            403,
            'teamDrivesParentLimit',
            'A shared drive item must have exactly one parent.',
          );
    }
    if (add.length === 0) {
      if (item.driveId !== null) {
        throw new ApiError(
          403,
          'teamDrivesParentLimit',
          'A shared drive item must have exactly one parent.',
        );
      }
      return this.tree.roots.get(item.owner!)!;
    }
    const target = this.#parentFor(call, add[0]!);
    if (target.space !== 'drive') throw this.#appDataError();
    if (target.within(item)) {
      throw new ApiError(400, 'badRequest', 'A folder cannot be moved into itself.');
    }
    if (target.driveId === item.driveId) {
      if (!this.#capabilities(caller, item)['canMoveItemWithinDrive']) throw forbidden(item.id);
      return target;
    }
    if (item.mimeType === FOLDER) {
      if (item.driveId !== null) unmodelled('moving a folder out of a shared drive');
      throw new ApiError(
        403,
        'teamDrivesFolderMoveInNotSupported',
        'Moving folders into shared drives is not supported.',
      );
    }
    if (!this.#capabilities(caller, item)['canMoveItemOutOfDrive']) {
      const owner = item.owner === null ? undefined : this.people.byId(item.owner);
      if (item.driveId === null && !this.tree.isMember(owner ?? null, target.driveId!)) {
        throw new ApiError(
          403,
          'fileOwnerNotMemberOfTeamDrive',
          'Cannot move a file into a shared drive as a writer when the owner of the file is not a member of that shared drive.',
        );
      }
      if (item.driveId !== null) throw forbidden(item.id);
    }
    return target;
  }

  #rehome(item: Item, parent: Item, user: User): void {
    if (parent.driveId === item.driveId) {
      item.parent = parent;
      return;
    }
    if (item.owner !== null) item.grants.delete(item.owner);
    item.owner = null;
    this.#place(item, parent, user);
  }

  #copy(call: Call): JsonObject {
    const { body, caller } = call;
    const user = signedIn(caller);
    const source = this.#find(call, call.path['fileId']!);
    this.#writable(
      body,
      'appProperties',
      'description',
      'id',
      'mimeType',
      'name',
      'originalFilename',
      'parents',
      'properties',
    );
    if (source.mimeType === FOLDER) {
      throw new ApiError(403, 'cannotCopyFile', 'This file cannot be copied by the user.');
    }
    if (body['mimeType'] !== undefined && body['mimeType'] !== source.mimeType) {
      unmodelled('files.copy with a conversion');
    }
    const parents = (body['parents'] ?? []) as string[];
    if (parents.length > 1) throw invalid('A file can have one parent only.', 'file.parents');
    const near = source.parent;
    const beside =
      near && this.#visible(caller, near) && this.#capabilities(caller, near)['canAddChildren'];
    const parent = this.#parentFor(call, parents[0] ?? (beside ? near.id : 'root'));
    if (parent.space !== source.space) throw this.#appDataError();
    const type = source.mimeType === SHORTCUT ? 'shortcuts' : 'files';
    const item = new Item({
      id: this.#claim(body['id'], { space: parent.space, type }),
      name: (body['name'] as string | undefined) ?? `Copy of ${source.name}`,
      mimeType: source.mimeType,
      now: this.tree.now(),
    });
    item.description = (body['description'] as string | undefined) ?? source.description;
    item.shortcutTarget = source.shortcutTarget;
    item.properties = this.#tags(source.properties, body['properties']);
    item.tags.set(caller.app, this.#tags(source.tags.get(caller.app) ?? {}, body['appProperties']));
    this.#place(item, parent, user);
    if (source.head) {
      item.originalFilename =
        (body['originalFilename'] as string | undefined) ?? source.originalFilename;
      this.tree.addRevision(
        item,
        user,
        { type: source.mimeType, bytes: source.head.bytes },
        flag(call, 'keepRevisionForever'),
      );
    }
    this.tree.touch(item, user);
    this.#add(item, user, caller.app);
    return this.file(caller, item);
  }

  #delete(call: Call): null {
    const item = this.#find(call, call.path['fileId']!, 'write');
    if (!this.#capabilities(call.caller, item)['canDelete']) throw forbidden(item.id);
    this.tree.destroy(item);
    return null;
  }

  // Reading files

  #get(call: Call): Answer {
    const item = this.#find(call, call.path['fileId']!);
    if (call.caller.user) item.openedBy.add(call.caller.user.permissionId);
    if (call.query.get('alt') !== 'media') return this.file(call.caller, item);
    if (!item.head) throw this.#notDownloadable();
    if (this.#role(call.caller, item) === null) throw forbidden(item.id);
    return this.#download(item.head, call.headers.get('range'));
  }

  #notDownloadable(): ApiError {
    return new ApiError(
      403,
      'fileNotDownloadable',
      'Only files with binary content can be downloaded. Use Export with Docs Editors files.',
      { location: 'alt', locationType: 'parameter' },
    );
  }

  #download(revision: Revision, range: string | null): Response {
    const { bytes, mimeType } = revision;
    const headers = { 'content-type': mimeType, 'accept-ranges': 'bytes' };
    const match = /^bytes=(\d+)-(\d*)$/.exec(range ?? '');
    if (!match) return new Response(bytes, { headers });
    const start = Number(match[1]);
    const end = Math.min(match[2] ? Number(match[2]) : Infinity, bytes.length - 1);
    if (start > end) {
      const total = { 'content-range': `bytes */${bytes.length}` };
      return new Response(null, { status: 416, headers: total });
    }
    return new Response(bytes.slice(start, end + 1), {
      status: 206,
      headers: { ...headers, 'content-range': `bytes ${start}-${end}/${bytes.length}` },
    });
  }

  #spaces(call: Call): Set<string> {
    const spaces = new Set(list(call.query.get('spaces') ?? 'drive'));
    for (const space of spaces) {
      if (space === 'appDataFolder') this.#appData(call.caller);
      else if (space !== 'drive') throw invalid('Invalid Value', 'spaces');
    }
    return spaces;
  }

  /** Validates driveId and the two flags that have to come with it. */
  #driveParam(call: Call): string | null {
    const all = flag(call, 'includeItemsFromAllDrives');
    if (all && !flag(call, 'supportsAllDrives')) {
      throw invalid('includeItemsFromAllDrives needs supportsAllDrives.', 'supportsAllDrives');
    }
    const id = call.query.get('driveId');
    if (id === null) return null;
    if (!flag(call, 'supportsAllDrives')) {
      throw invalid('driveId needs supportsAllDrives.', 'supportsAllDrives');
    }
    if (!this.tree.isMember(signedIn(call.caller), id)) {
      throw new ApiError(
        403,
        'teamDriveMembershipRequired',
        'The attempted action requires shared drive membership.',
      );
    }
    return id;
  }

  #list(call: Call): JsonObject {
    const { caller, query } = call;
    const user = signedIn(caller);
    const driveId = this.#driveParam(call);
    const corpora = query.get('corpora') ?? 'user';
    const all = flag(call, 'includeItemsFromAllDrives');
    if ((corpora === 'drive') !== (driveId !== null)) {
      throw invalid('driveId and corpora=drive go together.', 'corpora');
    }
    if (corpora === 'domain') unmodelled('files.list with corpora=domain');
    if (!['user', 'drive', 'allDrives'].includes(corpora))
      throw invalid('Invalid Value', 'corpora');
    if (corpora !== 'user' && !all) {
      throw invalid('This corpora needs includeItemsFromAllDrives.', 'includeItemsFromAllDrives');
    }
    const spaces = this.#spaces(call);
    const q = query.get('q');
    const matches = q === null ? () => true : parseQuery(q);
    const order = this.#order(query.get('orderBy'), q);

    const inCorpus = (item: Item): boolean => {
      if (!spaces.has(item.space)) return false;
      const named = this.tree.access(item).has(user.permissionId);
      if (item.driveId === null) return corpora !== 'drive' && named;
      if (!all) return false;
      if (corpora === 'drive') return item.driveId === driveId;
      const member = this.tree.isMember(user, item.driveId);
      if (!member) return named;
      return corpora === 'allDrives' || item.openedBy.has(user.permissionId);
    };
    const { ids, next } = this.#pager.page(call, { standard: 100, max: 1000 }, () =>
      [...this.tree.items.values()]
        .filter(
          (item) =>
            inCorpus(item) &&
            this.#visible(caller, item) &&
            matches(this.#searchable(caller, item)),
        )
        .toSorted(order)
        .map((item) => item.id),
    );
    return drop({
      kind: 'drive#fileList',
      incompleteSearch: false,
      files: ids.flatMap((id) => {
        const item = this.tree.items.get(id);
        return item && this.#visible(caller, item) ? [this.file(caller, item)] : [];
      }),
      nextPageToken: next ?? undefined,
    });
  }

  #searchable(caller: Caller, item: Item): Searchable {
    const user = caller.user!;
    const access = [...this.tree.access(item).values()];
    const emails = (least: Role) =>
      access.filter((a) => atLeast(a.role, least)).flatMap((a) => a.grant.email ?? []);
    const root = this.tree.root(user);
    return {
      name: item.name,
      get text() {
        return [item.name, item.description, new TextDecoder().decode(item.content)].map(
          (text) => text ?? '',
        );
      },
      mimeType: item.mimeType,
      createdTime: iso(item.created),
      modifiedTime: iso(item.modified),
      trashed: item.trashed,
      sharedWithMe: item.grants.has(user.permissionId) && item.owner !== user.permissionId,
      parents: [
        ...item.parents,
        ...(item.parent === root ? ['root'] : []),
        ...(item.parent?.kind === 'root' && item.space === 'appDataFolder'
          ? ['appDataFolder']
          : []),
      ],
      owners: access.filter((a) => a.role === 'owner').flatMap((a) => a.grant.email ?? []),
      writers: emails('writer'),
      readers: emails('reader'),
      properties: item.properties,
      appProperties: item.tags.get(caller.app) ?? {},
      shortcutTarget: item.shortcutTarget,
    };
  }

  #order(orderBy: string | null, q: string | null): (a: Item, b: Item) => number {
    if (orderBy !== null && q?.includes('fullText')) {
      throw new ApiError(
        400,
        'badRequest',
        'Sorting is not supported for queries with fullText terms. Results are always in descending relevance order.',
        { location: 'orderBy', locationType: 'parameter' },
      );
    }
    const keys: Record<string, (item: Item) => string | number> = {
      createdTime: (item) => item.created,
      folder: (item) => (item.mimeType === FOLDER ? 0 : 1),
      modifiedTime: (item) => item.modified,
      name: (item) => item.name.toLowerCase(),
      name_natural: (item) => item.name.toLowerCase(),
      quotaBytesUsed: (item) => item.content.length,
      recency: (item) => item.modified,
    };
    const terms = list(orderBy ?? 'modifiedTime desc').map((term) => {
      const [name = '', direction] = term.split(/\s+/);
      const key = keys[name];
      if (!key || (direction !== undefined && direction !== 'desc')) {
        throw invalid('Invalid Value', 'orderBy');
      }
      return { name, key, sign: direction === 'desc' ? -1 : 1 };
    });
    const natural = new Intl.Collator('en', { numeric: true });
    return (a, b) => {
      for (const { name, key, sign } of terms) {
        const [x, y] = [key(a), key(b)];
        if (x === y) continue;
        if (name === 'name_natural') return sign * natural.compare(String(x), String(y));
        return x < y ? -sign : sign;
      }
      return 0;
    };
  }

  // Changes

  /** Page tokens are positions, so a token from any log is accepted by any other, as in Drive. */
  static readonly #FIRST = 1000;

  #logFor(call: Call) {
    const driveId = this.#driveParam(call);
    return this.tree.log(driveId ?? signedIn(call.caller).permissionId);
  }

  #startPageToken(call: Call): JsonObject {
    return {
      kind: 'drive#startPageToken',
      startPageToken: String(this.#logFor(call).length + Drive.#FIRST),
    };
  }

  #changes(call: Call): JsonObject {
    const { caller, query } = call;
    const log = this.#logFor(call);
    const token = query.get('pageToken')!;
    const from = Number(token) - Drive.#FIRST;
    if (!/^\d+$/.test(token) || from < 0 || from > log.length) {
      throw invalid('Invalid Value', 'pageToken');
    }
    const all = flag(call, 'includeItemsFromAllDrives');
    if (query.has('driveId') && !all) {
      throw invalid('driveId needs includeItemsFromAllDrives.', 'includeItemsFromAllDrives');
    }
    const spaces = this.#spaces(call);
    const size = Math.min(Number(query.get('pageSize') ?? 100), 1000);
    if (size < 1) throw invalid('Invalid Value', 'pageSize');
    const last = new Map(log.map((entry, i) => [entry.item ?? entry.drive, i]));

    const changes: JsonObject[] = [];
    let at = from;
    for (; at < log.length && changes.length < size; at += 1) {
      const { item, drive, time } = log[at]!;
      if (last.get(item ?? drive) !== at) continue;
      if (drive !== undefined) {
        if (all) {
          const removed = !this.tree.isMember(caller.user, drive);
          changes.push({
            kind: 'drive#change',
            changeType: 'drive',
            time: iso(time),
            removed,
            driveId: drive,
          });
        }
        continue;
      }
      if (!item || !spaces.has(item.space) || !this.#authorised(caller, item)) continue;
      if (item.driveId !== null && !all) continue;
      const removed = !this.tree.items.has(item.id) || !this.tree.reach(caller.user, item);
      if (removed && !flag(call, 'includeRemoved', true)) continue;
      changes.push({
        kind: 'drive#change',
        changeType: 'file',
        time: iso(time),
        removed,
        fileId: item.id,
        ...(!removed && { file: this.file(caller, item) }),
      });
    }
    const done = at === log.length;
    return {
      kind: 'drive#changeList',
      changes,
      [done ? 'newStartPageToken' : 'nextPageToken']: String(at + Drive.#FIRST),
    };
  }

  // Shared drives

  #drive(call: Call, role: Role): SharedDrive {
    const id = call.path['driveId']!;
    const drive = this.tree.drives.get(id);
    if (!drive || !this.tree.isMember(call.caller.user, id)) {
      throw new ApiError(404, 'notFound', `Shared drive not found: ${id}`);
    }
    this.#need(call.caller, drive.root, role);
    return drive;
  }

  #driveResource(drive: SharedDrive): JsonObject {
    return {
      kind: 'drive#drive',
      id: drive.root.id,
      name: drive.name,
      createdTime: iso(drive.created),
      restrictions: { ...drive.restrictions },
    };
  }

  #createDrive(call: Call): JsonObject {
    const user = signedIn(call.caller);
    if (!user.canCreateDrives) {
      throw new ApiError(
        403,
        'userCannotCreateTeamDrives',
        'The user cannot create new shared drives.',
      );
    }
    this.#writable(call.body, 'name');
    const requestId = call.query.get('requestId')!;
    if (this.#requestIds.has(requestId)) {
      throw new ApiError(409, 'conflict', 'A shared drive was already created by this request.');
    }
    this.#requestIds.add(requestId);
    const now = this.tree.now();
    const root = new Item({ id: newId('0A'), name: 'Drive', mimeType: FOLDER, now });
    root.kind = 'drive';
    root.driveId = root.id;
    const drive: SharedDrive = {
      root,
      name: (call.body['name'] as string | undefined) ?? 'Untitled',
      domain: domainOf(user.email),
      created: now,
      restrictions: {
        domainUsersOnly: false,
        driveMembersOnly: false,
        sharingFoldersRequiresOrganizerPermission: false,
      },
    };
    this.tree.drives.set(root.id, drive);
    const grant: Grant = { type: 'user', role: 'organizer', email: user.email };
    this.tree.setGrant(root, user.permissionId, grant);
    return this.#driveResource(drive);
  }

  #listDrives(call: Call): JsonObject {
    const user = signedIn(call.caller);
    const { ids, next } = this.#pager.page(call, { standard: 10, max: 100 }, () =>
      [...this.tree.drives.keys()].filter((id) => this.tree.isMember(user, id)),
    );
    return drop({
      kind: 'drive#driveList',
      drives: ids.flatMap((id) => {
        const drive = this.tree.drives.get(id);
        return drive ? [this.#driveResource(drive)] : [];
      }),
      nextPageToken: next ?? undefined,
    });
  }

  #updateDrive(call: Call): JsonObject {
    const drive = this.#drive(call, 'organizer');
    this.#writable(call.body, 'name', 'restrictions');
    this.tree.mutate(this.tree.subtree(drive.root), () => {
      if (call.body['name'] !== undefined) drive.name = call.body['name'] as string;
      Object.assign(drive.restrictions, call.body['restrictions']);
    });
    return this.#driveResource(drive);
  }

  #deleteDrive(call: Call): null {
    const { root } = this.#drive(call, 'organizer');
    const items = this.tree.subtree(root).slice(1);
    if (items.some((item) => !item.trashed)) {
      throw new ApiError(403, 'cannotDeleteTeamDriveWithItems', 'The shared drive is not empty.');
    }
    for (const item of items) {
      this.tree.items.delete(item.id);
      this.tree.graves.set(item.id, item);
    }
    this.tree.drives.delete(root.id);
    for (const id of root.grants.keys()) {
      this.tree.log(id).push({ time: this.tree.now(), drive: root.id });
    }
    return null;
  }

  // Permissions

  /** An item whose access list the caller may see. */
  #acl(call: Call, use: 'read' | 'write'): Item {
    const item = this.#find(call, call.path['fileId']!, use);
    if (item.space === 'appDataFolder') throw this.#appDataError();
    this.#need(call.caller, item, 'writer');
    return item;
  }

  #entry(item: Item, id: string): Access {
    const access = this.tree.access(item).get(id);
    if (!access) {
      throw new ApiError(404, 'notFound', `Permission not found: ${id}.`, {
        location: 'permissionId',
        locationType: 'parameter',
      });
    }
    return access;
  }

  #getPermission(call: Call): JsonObject {
    const item = this.#acl(call, 'read');
    const id = call.path['permissionId']!;
    return this.#permission(item, id, this.#entry(item, id));
  }

  #listPermissions(call: Call): JsonObject {
    const item = this.#acl(call, 'read');
    // Drive returns every permission at once outside shared drives, unless asked for pages.
    const standard = item.driveId === null ? Infinity : 100;
    const { ids, next } = this.#pager.page(call, { standard, max: standard }, () => [
      ...this.tree.access(item).keys(),
    ]);
    const access = this.tree.access(item);
    return drop({
      kind: 'drive#permissionList',
      permissions: ids.flatMap((id) => {
        const entry = access.get(id);
        return entry ? [this.#permission(item, id, entry)] : [];
      }),
      nextPageToken: next ?? undefined,
    });
  }

  #share(call: Call): JsonObject {
    const { body, caller, query } = call;
    const item = this.#find(call, call.path['fileId']!, 'write');
    if (item.space === 'appDataFolder') throw this.#appDataError();
    signedIn(caller);
    if (!this.#canShare(caller, item)) throw forbidden(item.id);
    this.#writable(body, 'allowFileDiscovery', 'emailAddress', 'expirationTime', 'role', 'type');
    const { type, role } = body as Record<string, string>;
    const email = (body['emailAddress'] as string | undefined)?.toLowerCase();
    if (type !== 'user' && type !== 'anyone') return unmodelled(`a permission of type ${type}`);
    if (!isRole(role)) throw invalid('The specified role is invalid.', 'permission.role');
    if (role === 'owner') return unmodelled('ownership transfer');
    this.#checkRole(caller, item, type, role);

    if (type === 'anyone' && query.has('sendNotificationEmail')) {
      throw new ApiError(
        403,
        'sendNotificationEmail',
        "The sendNotificationEmail parameter is only applicable for permissions of type 'user' or 'group', and must not be disabled for ownership transfers.",
      );
    }
    const notify = type === 'user' && flag(call, 'sendNotificationEmail', true);
    const message = query.get('emailMessage');
    if (message !== null && !notify) {
      throw new ApiError(
        403,
        'emailMessage',
        "The emailMessage parameter is only applicable when sendNotificationEmail=true and the permission type is 'user' or 'group'.",
      );
    }
    if ((type === 'user') !== (email !== undefined)) {
      throw invalid('emailAddress goes with the types user and group.', 'permission.emailAddress');
    }
    const id = email === undefined ? ANYONE : this.people.idOf(email);
    this.#checkDrivePolicy(item, id, email);
    if (email !== undefined && !this.people.byEmail(email) && !notify) {
      throw badSharing(`${email} has no Google Account, so a notification must be sent.`);
    }
    if (this.tree.access(item).get(id)?.role === 'owner') {
      throw badSharing('The owner already has full access.');
    }
    const expires = this.#expiry(item, type, role, body['expirationTime']);
    const grant: Grant = {
      type,
      role,
      ...(email !== undefined && { email }),
      ...(expires !== undefined && { expires }),
      ...(body['allowFileDiscovery'] === true && { allowFileDiscovery: true }),
    };
    this.tree.setGrant(item, id, grant);
    if (notify && email !== undefined) {
      if (email.endsWith('.invalid')) {
        throw badSharing(
          `Sorry, the items were successfully shared but emails could not be sent to ${email}.`,
        );
      }
      this.outbox.push({ to: email, fileId: item.id, message });
    }
    return this.#permission(item, id, this.#entry(item, id));
  }

  #checkRole(caller: Caller, item: Item, type: string, role: Role): void {
    const members = item.kind === 'drive';
    const allowed =
      type === 'anyone'
        ? !members && !atLeast(role, 'fileOrganizer')
        : role === 'organizer'
          ? members
          : role === 'fileOrganizer'
            ? item.driveId !== null && item.mimeType === FOLDER
            : true;
    if (!allowed) throw invalid('The specified role is invalid for this item.', 'permission.role');
    if (!atLeast(this.#role(caller, item), role)) throw forbidden(item.id);
  }

  #checkDrivePolicy(item: Item, id: string, email: string | undefined): void {
    const drive = item.driveId === null ? undefined : this.tree.drives.get(item.driveId);
    if (!drive) return;
    const { domainUsersOnly, driveMembersOnly } = drive.restrictions;
    const outsider = email === undefined || domainOf(email) !== drive.domain;
    const stranger = item.kind !== 'drive' && !drive.root.grants.has(id);
    if ((domainUsersOnly && outsider) || (driveMembersOnly && stranger)) {
      throw badSharing('ACL change not allowed.');
    }
  }

  #expiry(item: Item, type: string, role: Role, value: Json | undefined): number | undefined {
    if (value === undefined || value === null) return undefined;
    const time = Date.parse(value as string);
    const now = this.tree.now();
    if (time <= now || time > now + YEAR) {
      throw invalid(
        'The expiration time must be in the future and at most one year ahead.',
        'permission.expirationTime',
      );
    }
    const owner = item.owner === null ? undefined : this.people.byId(item.owner);
    const eligible = item.driveId !== null || owner?.workspace === true;
    const fits = type === 'user' && (item.mimeType !== FOLDER || role === 'reader');
    if (!eligible || !fits || item.kind === 'drive') {
      throw new ApiError(
        403,
        'cannotSetExpiration',
        'Expiration dates cannot be set on this item.',
      );
    }
    return time;
  }

  /** A permission that sits on the item itself, which is the only kind that can be changed there. */
  #direct(item: Item, id: string): Grant {
    this.#entry(item, id);
    const grant = item.grants.get(id);
    if (grant) return grant;
    throw item.driveId === null
      ? new ApiError(
          403,
          'cannotModifyInheritedPermission',
          'Cannot update or delete an inherited permission on an item.',
        )
      : new ApiError(
          403,
          'cannotModifyInheritedTeamDrivePermission',
          'Cannot update or delete an inherited permission on a shared drive item.',
        );
  }

  #updatePermission(call: Call): JsonObject {
    const { body, caller } = call;
    const item = this.#find(call, call.path['fileId']!, 'write');
    if (!this.#canShare(caller, item)) throw forbidden(item.id);
    const id = call.path['permissionId']!;
    const grant = this.#direct(item, id);
    this.#writable(body, 'expirationTime', 'role');
    const role = body['role'] ?? grant.role;
    if (!isRole(role)) throw invalid('The specified role is invalid.', 'permission.role');
    if (role === 'owner' || grant.role === 'owner') throw forbidden(item.id);
    this.#checkRole(caller, item, grant.type, role);
    const clear = flag(call, 'removeExpiration');
    if (clear && body['expirationTime'] !== undefined) {
      throw invalid('removeExpiration and expirationTime exclude each other.', 'removeExpiration');
    }
    if (body['expirationTime'] === null) {
      throw invalid('Use removeExpiration to clear an expiration time.', 'expirationTime');
    }
    const { expires: old, ...rest } = grant;
    const keep = clear || old === undefined ? undefined : iso(old);
    const expires = this.#expiry(item, grant.type, role, body['expirationTime'] ?? keep);
    this.tree.setGrant(item, id, { ...rest, role, ...(expires !== undefined && { expires }) });
    return this.#permission(item, id, this.#entry(item, id));
  }

  #unshare(call: Call): null {
    const { caller } = call;
    const item = this.#find(call, call.path['fileId']!, 'write');
    const id = call.path['permissionId']!;
    // Anyone may give up their own access.
    if (id !== caller.user?.permissionId && !this.#canShare(caller, item)) throw forbidden(item.id);
    if (this.#direct(item, id).role === 'owner') throw forbidden(item.id);
    this.tree.setGrant(item, id, null);
    return null;
  }

  // Revisions

  #history(call: Call, use: 'read' | 'write'): Item {
    const item = this.#find(call, call.path['fileId']!, use, true);
    if (!item.binary) {
      throw new ApiError(403, 'revisionsNotSupported', 'The file does not support revisions.');
    }
    this.#need(call.caller, item, 'writer');
    return item;
  }

  #revision(call: Call, item: Item): Revision {
    const id = call.path['revisionId']!;
    const revision = id === 'head' ? item.head : item.revisions.find((r) => r.id === id);
    if (revision) return revision;
    throw new ApiError(404, 'notFound', `Revision not found: ${id}.`, {
      location: 'revisionId',
      locationType: 'parameter',
    });
  }

  #revisionResource(caller: Caller, item: Item, r: Revision): JsonObject {
    return {
      kind: 'drive#revision',
      id: r.id,
      mimeType: r.mimeType,
      modifiedTime: iso(r.modified),
      keepForever: r.keepForever,
      lastModifyingUser: this.#user(r.by, caller),
      originalFilename: item.originalFilename ?? item.name,
      size: String(r.bytes.length),
      md5Checksum: r.md5,
    };
  }

  #listRevisions(call: Call): JsonObject {
    const item = this.#history(call, 'read');
    const { ids, next } = this.#pager.page(call, { standard: 200, max: 1000 }, () =>
      item.revisions.map((r) => r.id),
    );
    return drop({
      kind: 'drive#revisionList',
      revisions: item.revisions
        .filter((r) => ids.includes(r.id))
        .map((r) => this.#revisionResource(call.caller, item, r)),
      nextPageToken: next ?? undefined,
    });
  }

  #getRevision(call: Call): Answer {
    const item = this.#history(call, 'read');
    const revision = this.#revision(call, item);
    if (call.query.get('alt') !== 'media') {
      return this.#revisionResource(call.caller, item, revision);
    }
    if (revision !== item.head && !revision.keepForever) {
      throw new ApiError(
        403,
        'download_restricted_for_revision',
        'This revision cannot be downloaded by the authenticated user.',
      );
    }
    return this.#download(revision, call.headers.get('range'));
  }

  #updateRevision(call: Call): JsonObject {
    const item = this.#history(call, 'write');
    const revision = this.#revision(call, item);
    this.#writable(call.body, 'keepForever');
    const keep = call.body['keepForever'];
    if (keep === false && revision.keepForever) {
      throw new ApiError(
        400,
        'illegalKeepForeverModification',
        'Bad Request. Cannot update a revision to false that is marked as keepForever.',
      );
    }
    if (keep === true && !revision.keepForever) {
      if (item.revisions.filter((r) => r.keepForever).length >= KEPT_REVISIONS) {
        throw invalid('A file can have at most 200 revisions that are kept forever.');
      }
      revision.keepForever = true;
    }
    return this.#revisionResource(call.caller, item, revision);
  }

  #deleteRevision(call: Call): null {
    const item = this.#history(call, 'write');
    const revision = this.#revision(call, item);
    if (item.revisions.length === 1) {
      throw invalid('The last remaining revision of a file cannot be deleted.', 'revisionId');
    }
    this.tree.mutate([item], () => {
      item.revisions = item.revisions.filter((r) => r !== revision);
      item.mimeType = item.head!.mimeType;
    });
    return null;
  }
}
