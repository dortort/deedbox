import { GoogleError } from './http.ts';
import type { GoogleRequest, Http } from './http.ts';

export interface DriveUser {
  displayName: string;
  permissionId: string;
  emailAddress?: string;
  photoLink?: string;
}

export interface About {
  user: DriveUser;
  /** Byte counts are decimal strings, as Drive sends them. No limit means unlimited storage. */
  storageQuota: {
    limit?: string;
    usage: string;
    usageInDrive?: string;
    usageInDriveTrash?: string;
  };
  canCreateDrives: boolean;
}

export interface Capabilities {
  canEdit: boolean;
  canTrash: boolean;
  canDelete: boolean;
  canShare: boolean;
  canAddChildren: boolean;
}

export interface DriveItem {
  id: string;
  name: string;
  originalFilename?: string;
  mimeType: string;
  parents?: string[];
  appProperties?: Record<string, string>;
  size?: string;
  md5Checksum?: string;
  sha256Checksum?: string;
  headRevisionId?: string;
  createdTime: string;
  modifiedTime: string;
  trashed: boolean;
  ownedByMe?: boolean;
  owners?: DriveUser[];
  lastModifyingUser?: DriveUser;
  driveId?: string;
  webViewLink?: string;
  thumbnailLink?: string;
  shortcutDetails?: { targetId: string; targetMimeType: string };
  capabilities: Capabilities;
  permissionIds?: string[];
  hasAugmentedPermissions?: boolean;
  inheritedPermissionsDisabled?: boolean;
}

export const ITEM_FIELDS =
  'id,name,originalFilename,mimeType,parents,appProperties,size,md5Checksum,sha256Checksum,' +
  'headRevisionId,createdTime,modifiedTime,trashed,ownedByMe,owners,lastModifyingUser,driveId,' +
  'webViewLink,thumbnailLink,shortcutDetails,' +
  'capabilities(canEdit,canTrash,canDelete,canShare,canAddChildren),' +
  'permissionIds,hasAugmentedPermissions,inheritedPermissionsDisabled';

export interface NewItem {
  id?: string;
  name: string;
  parents: string[];
  mimeType?: string;
  originalFilename?: string;
  appProperties?: Record<string, string>;
}

export interface ItemUpdate {
  name?: string;
  appProperties?: Record<string, string | null>;
  trashed?: boolean;
  addParents?: string[];
  removeParents?: string[];
}

export interface Change {
  fileId: string;
  removed: boolean;
  file?: DriveItem;
}

export interface Revision {
  id: string;
  modifiedTime: string;
  keepForever: boolean;
  lastModifyingUser?: { displayName: string; permissionId: string };
}

export interface Permission {
  id: string;
  type: 'user' | 'group' | 'domain' | 'anyone';
  role: string;
  emailAddress?: string;
  displayName?: string;
  expirationTime?: string;
  inherited: boolean;
}

export interface NewPermission {
  type: 'user' | 'anyone';
  role: 'reader' | 'writer' | 'fileOrganizer';
  emailAddress?: string;
  emailMessage?: string;
  notify?: boolean;
  expirationTime?: string;
}

export interface PermissionUpdate {
  role?: string;
  expirationTime?: string | null;
}

/** For the reads and the write of one round of a save. See GoogleRequest. */
export interface InTime {
  deadline?: number;
}

export interface Drive {
  about(): Promise<About>;
  setResourceKeys(keys: ReadonlyMap<string, string>): void;
  get(id: string, o?: InTime): Promise<DriveItem>;
  list(
    q: string,
    opts?: {
      driveId?: string;
      space?: 'drive' | 'appDataFolder';
      orderBy?: string;
      /** What is in the trash, instead of what is not. */
      trashed?: true;
    },
  ): AsyncIterable<DriveItem>;
  ids(count: number, space?: 'drive' | 'appDataFolder'): Promise<string[]>;
  createFolder(m: NewItem): Promise<DriveItem>;
  createText(m: NewItem, text: string, o?: InTime): Promise<DriveItem>;
  replaceText(id: string, text: string, mimeType: string, o?: InTime): Promise<DriveItem>;
  update(id: string, m: ItemUpdate): Promise<DriveItem>;
  copy(id: string, m: NewItem): Promise<DriveItem>;
  createShortcut(m: NewItem, targetId: string): Promise<DriveItem>;
  delete(id: string): Promise<void>;
  content(id: string, opts?: InTime & { revisionId?: string; signal?: AbortSignal }): Promise<Blob>;
  /** Gives the content as it arrives. From a later byte the status is 206, unless Drive sends it whole. */
  read(id: string, opts?: { from?: number; signal?: AbortSignal }): Promise<Response>;
  startPageToken(driveId?: string): Promise<string>;
  changes(
    token: string,
    driveId?: string,
  ): Promise<{ changes: Change[]; next?: string; newStart?: string }>;
  revisions(id: string): Promise<Revision[]>;
  keepRevision(id: string, revisionId: string, keep: boolean): Promise<void>;
  deleteRevision(id: string, revisionId: string): Promise<void>;
  permissions: {
    list(id: string): Promise<Permission[]>;
    create(id: string, p: NewPermission): Promise<Permission>;
    update(id: string, permissionId: string, p: PermissionUpdate): Promise<Permission>;
    delete(id: string, permissionId: string): Promise<void>;
  };
}

const API = 'https://www.googleapis.com/drive/v3';
const UPLOAD = 'https://www.googleapis.com/upload/drive/v3/files';
/** Google takes no more than this in one request with the metadata. */
const MAX_MULTIPART = 5_000_000;
const FOLDER = 'application/vnd.google-apps.folder';
const SHORTCUT = 'application/vnd.google-apps.shortcut';
const PERMISSION_FIELDS =
  'id,type,role,emailAddress,displayName,expirationTime,permissionDetails(inherited)';
const REVISION_FIELDS = 'id,modifiedTime,keepForever,lastModifyingUser(displayName,permissionId)';

export function filesUrl(id?: string): string {
  return id === undefined ? UPLOAD : `${UPLOAD}/${encodeURIComponent(id)}`;
}

interface RawPermission extends Omit<Permission, 'inherited'> {
  permissionDetails?: { inherited: boolean }[];
}

function toPermission({ permissionDetails: details = [], ...rest }: RawPermission): Permission {
  // One entry can combine an inherited role with a direct one, and the direct one can be removed.
  return { ...rest, inherited: details.length > 0 && details.every((entry) => entry.inherited) };
}

async function collect<T>(items: AsyncIterable<T>): Promise<T[]> {
  const all: T[] = [];
  for await (const item of items) all.push(item);
  return all;
}

/** Metadata and content in one request, for the small documents the app writes itself. */
function multipart(metadata: object, text: string, mimeType: string) {
  const boundary = `deedbox-${crypto.randomUUID()}`;
  const part = (type: string, body: string) =>
    `--${boundary}\r\nContent-Type: ${type}\r\n\r\n${body}\r\n`;
  return {
    headers: { 'Content-Type': `multipart/related; boundary=${boundary}` },
    body:
      part('application/json; charset=UTF-8', JSON.stringify(metadata)) +
      part(`${mimeType}; charset=UTF-8`, text) +
      `--${boundary}--`,
  };
}

/** The address that takes the content. */
export async function startUpload(
  http: Http,
  {
    metadata,
    type,
    size,
    headers,
    ...r
  }: Pick<GoogleRequest, 'method' | 'url' | 'headers' | 'signal' | 'deadline'> & {
    metadata: object;
    type: string;
    size: number;
  },
): Promise<string> {
  const response = await http.send({
    ...r,
    query: { uploadType: 'resumable', supportsAllDrives: true, fields: ITEM_FIELDS },
    headers: {
      ...headers,
      'X-Upload-Content-Type': type,
      'X-Upload-Content-Length': String(size),
    },
    json: metadata,
  });
  const location = response.headers.get('Location');
  if (!location) throw new GoogleError('server', response.status, 'no upload session');
  return location;
}

/** A retry of a create that had already worked answers 409. */
export async function createdBefore<T>(
  id: string | undefined,
  create: () => Promise<T>,
  get: (id: string) => Promise<T>,
): Promise<T> {
  try {
    return await create();
  } catch (error) {
    if (id !== undefined && error instanceof GoogleError && error.kind === 'conflict') {
      return get(id);
    }
    throw error;
  }
}

export function createDrive(http: Http): Drive {
  let resourceKeys: ReadonlyMap<string, string> = new Map();
  const permissionWrites = new Map<string, Promise<unknown>>();

  const all = { supportsAllDrives: true };
  const item = { ...all, fields: ITEM_FIELDS };

  function file(id: string, rest = ''): { url: string; headers?: Record<string, string> } {
    const url = `${API}/files/${encodeURIComponent(id)}${rest}`;
    const key = resourceKeys.get(id);
    return key ? { url, headers: { 'X-Goog-Drive-Resource-Keys': `${id}/${key}` } } : { url };
  }

  const headersOf = (id: string) => {
    const { headers } = file(id);
    return headers && { headers };
  };

  async function writeText(
    r: Pick<GoogleRequest, 'url' | 'headers' | 'deadline'> & { method: 'POST' | 'PATCH' },
    metadata: { mimeType?: string },
    text: string,
  ): Promise<DriveItem> {
    const type = metadata.mimeType ?? 'text/plain';
    const { body: parts, headers } = multipart(metadata, text, type);
    if (new Blob([parts]).size <= MAX_MULTIPART) {
      return http.json({
        ...r,
        query: { ...item, uploadType: 'multipart' },
        headers: { ...r.headers, ...headers },
        body: parts,
      });
    }
    const body = new Blob([text]);
    const url = await startUpload(http, { ...r, metadata, type, size: body.size });
    const { deadline } = r;
    return http.json({
      method: 'PUT',
      url,
      headers: { 'Content-Type': type },
      body,
      ...(deadline !== undefined && { deadline }),
    });
  }

  const get = (id: string, o: InTime = {}) =>
    http.json<DriveItem>({ ...file(id), query: item, ...o });

  function create(m: NewItem, extra?: object): Promise<DriveItem> {
    const send = () =>
      http.json<DriveItem>({
        method: 'POST',
        url: `${API}/files`,
        query: item,
        json: { ...m, ...extra },
      });
    return createdBefore(m.id, send, get);
  }

  async function* pages<T>(r: GoogleRequest, key: string): AsyncIterable<T> {
    let pageToken: string | undefined;
    do {
      const page: Record<string, unknown> = await http.json({
        ...r,
        query: { ...r.query, pageToken },
      });
      yield* (page[key] ?? []) as T[];
      pageToken = page['nextPageToken'] as string | undefined;
    } while (pageToken);
  }

  /** Google asks for one permission change at a time on an item, or some of them are lost. */
  function inSequence<T>(id: string, write: () => Promise<T>): Promise<T> {
    const before = permissionWrites.get(id) ?? Promise.resolve();
    const now = (async () => {
      await before.catch(() => {});
      return write();
    })();
    permissionWrites.set(id, now);
    return now;
  }

  return {
    about: () =>
      http.json({
        url: `${API}/about`,
        query: {
          fields:
            'user(displayName,permissionId,emailAddress,photoLink),storageQuota,canCreateDrives',
        },
      }),

    setResourceKeys(keys) {
      resourceKeys = keys;
    },

    get,

    list: (q, { driveId, space = 'drive', orderBy, trashed = false } = {}) =>
      pages<DriveItem>(
        {
          url: `${API}/files`,
          query: {
            ...all,
            includeItemsFromAllDrives: true,
            q: `${q && `(${q}) and `}trashed=${trashed}`,
            corpora: driveId ? 'drive' : 'user',
            driveId,
            spaces: space,
            orderBy,
            pageSize: 1000,
            fields: `nextPageToken,files(${ITEM_FIELDS})`,
          },
        },
        'files',
      ),

    async ids(count, space = 'drive') {
      const { ids } = await http.json<{ ids: string[] }>({
        url: `${API}/files/generateIds`,
        query: { count, space },
      });
      return ids;
    },

    createFolder: (m) => create(m, { mimeType: FOLDER }),

    createText(m, text, o = {}) {
      const send = () => writeText({ method: 'POST', url: filesUrl(), ...o }, m, text);
      return createdBefore(m.id, send, (id) => get(id, o));
    },

    replaceText: (id, text, mimeType, o = {}) =>
      writeText({ method: 'PATCH', url: filesUrl(id), ...headersOf(id), ...o }, { mimeType }, text),

    update: (id, { addParents, removeParents, ...json }) =>
      http.json({
        method: 'PATCH',
        ...file(id),
        query: {
          ...item,
          addParents: addParents?.join(','),
          removeParents: removeParents?.join(','),
        },
        json,
      }),

    copy(id, m) {
      const send = () =>
        http.json<DriveItem>({ method: 'POST', ...file(id, '/copy'), query: item, json: m });
      return createdBefore(m.id, send, get);
    },

    createShortcut: (m, targetId) =>
      create(m, { mimeType: SHORTCUT, shortcutDetails: { targetId } }),

    delete: (id) => http.json({ method: 'DELETE', ...file(id), query: all }),

    content: (id, { revisionId, signal, deadline } = {}) =>
      http.blob({
        ...(revisionId === undefined
          ? { ...file(id), query: { ...all, alt: 'media' } }
          : {
              ...file(id, `/revisions/${encodeURIComponent(revisionId)}`),
              query: { alt: 'media' },
            }),
        ...(signal && { signal }),
        ...(deadline !== undefined && { deadline }),
      }),

    read(id, { from = 0, signal } = {}) {
      const { url, headers } = file(id);
      return http.send({
        url,
        query: { ...all, alt: 'media' },
        headers: { ...headers, ...(from > 0 && { Range: `bytes=${from}-` }) },
        ...(signal && { signal }),
      });
    },

    async startPageToken(driveId) {
      const { startPageToken } = await http.json<{ startPageToken: string }>({
        url: `${API}/changes/startPageToken`,
        query: { ...all, driveId },
      });
      return startPageToken;
    },

    async changes(pageToken, driveId) {
      const page = await http.json<{
        changes?: (Change & { changeType?: string })[];
        nextPageToken?: string;
        newStartPageToken?: string;
      }>({
        url: `${API}/changes`,
        query: {
          ...all,
          includeItemsFromAllDrives: true,
          pageToken,
          driveId,
          pageSize: 1000,
          fields: `nextPageToken,newStartPageToken,changes(changeType,fileId,removed,file(${ITEM_FIELDS}))`,
        },
      });
      return {
        changes: (page.changes ?? [])
          .filter(({ changeType }) => changeType !== 'drive')
          .map(({ changeType: _, ...change }) => change),
        ...(page.nextPageToken && { next: page.nextPageToken }),
        ...(page.newStartPageToken && { newStart: page.newStartPageToken }),
      };
    },

    revisions: (id) =>
      collect(
        pages<Revision>(
          {
            ...file(id, '/revisions'),
            query: { pageSize: 1000, fields: `nextPageToken,revisions(${REVISION_FIELDS})` },
          },
          'revisions',
        ),
      ),

    async keepRevision(id, revisionId, keepForever) {
      await http.json({
        method: 'PATCH',
        ...file(id, `/revisions/${encodeURIComponent(revisionId)}`),
        json: { keepForever },
      });
    },

    deleteRevision: (id, revisionId) =>
      http.json({ method: 'DELETE', ...file(id, `/revisions/${encodeURIComponent(revisionId)}`) }),

    permissions: {
      async list(id) {
        const found = pages<RawPermission>(
          {
            ...file(id, '/permissions'),
            query: {
              ...all,
              pageSize: 100,
              fields: `nextPageToken,permissions(${PERMISSION_FIELDS})`,
            },
          },
          'permissions',
        );
        return (await collect(found)).map(toPermission);
      },

      create: (id, { notify = true, emailMessage, ...json }) =>
        inSequence(id, async () =>
          toPermission(
            await http.json({
              method: 'POST',
              ...file(id, '/permissions'),
              query: {
                ...all,
                fields: PERMISSION_FIELDS,
                // Drive refuses both parameters for a link that anyone can open.
                ...(json.type === 'user' && {
                  sendNotificationEmail: notify,
                  emailMessage: notify ? emailMessage : undefined,
                }),
              },
              json,
            }),
          ),
        ),

      update: (id, permissionId, { role, expirationTime }) =>
        inSequence(id, async () =>
          toPermission(
            await http.json({
              method: 'PATCH',
              ...file(id, `/permissions/${encodeURIComponent(permissionId)}`),
              query: {
                ...all,
                fields: PERMISSION_FIELDS,
                removeExpiration: expirationTime === null ? true : undefined,
              },
              json: { role, expirationTime: expirationTime ?? undefined },
            }),
          ),
        ),

      delete: (id, permissionId) =>
        inSequence(id, () =>
          http.json({
            method: 'DELETE',
            ...file(id, `/permissions/${encodeURIComponent(permissionId)}`),
            query: all,
          }),
        ),
    },
  };
}
