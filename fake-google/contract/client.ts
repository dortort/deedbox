import type { Json, JsonObject } from '../schema.ts';

export const DRIVE = 'https://www.googleapis.com/drive/v3';
export const UPLOAD = 'https://www.googleapis.com/upload/drive/v3';
export const CALENDAR = 'https://www.googleapis.com/calendar/v3';

export type Fetch = typeof fetch;
export type Query = Record<string, string | number | boolean>;

/** Somebody signed in with drive.file, drive.appdata and calendar.app.created. */
export interface Person {
  fetch: Fetch;
}

/** The fake, or a real account. */
export interface Target {
  me: Person;
  /** A second account that has never opened a file of the first one with this app. */
  other: Person & { email: string };
}

export interface Reply {
  status: number;
  /** `error.errors[0].reason` when the call failed. */
  reason: string | undefined;
  // Tests read replies of every shape, and a wrong path fails the assertion.
  // oxlint-disable-next-line typescript/no-explicit-any
  body: any;
  headers: Headers;
}

export async function send(
  { fetch }: Person,
  method: string,
  url: string,
  o: {
    query?: Query;
    json?: JsonObject;
    body?: string | Uint8Array<ArrayBuffer>;
    headers?: Record<string, string>;
  } = {},
): Promise<Reply> {
  const target = new URL(url);
  for (const [k, v] of Object.entries(o.query ?? {})) target.searchParams.append(k, String(v));
  const response = await fetch(target, {
    method,
    headers: { ...(o.json && { 'content-type': 'application/json' }), ...o.headers },
    ...(o.json ? { body: JSON.stringify(o.json) } : o.body !== undefined && { body: o.body }),
  });
  const type = response.headers.get('content-type') ?? '';
  const text = await response.text();
  const body = type.startsWith('application/json') && text ? JSON.parse(text) : text;
  return {
    status: response.status,
    reason: body?.error?.errors?.[0]?.reason,
    body,
    headers: response.headers,
  };
}

export const FIELDS =
  'id,name,originalFilename,mimeType,parents,appProperties,size,md5Checksum,sha256Checksum,' +
  'headRevisionId,modifiedTime,trashed,ownedByMe,driveId,webViewLink,shortcutDetails,permissionIds,' +
  'capabilities(canEdit,canTrash,canDelete,canShare,canAddChildren,canListChildren),' +
  'hasAugmentedPermissions,inheritedPermissionsDisabled';

const drives = { supportsAllDrives: true };

export const createFile = (p: Person, json: JsonObject) =>
  send(p, 'POST', `${DRIVE}/files`, { query: { ...drives, fields: FIELDS }, json });

export const createFolder = (p: Person, name: string, parent?: string) =>
  createFile(p, {
    name,
    mimeType: 'application/vnd.google-apps.folder',
    ...(parent !== undefined && { parents: [parent] }),
  });

/** Multipart, the way the app writes its JSON documents. */
export function putText(
  p: Person,
  target: { id: string } | { create: JsonObject },
  content: string,
  mimeType = 'text/plain',
): Promise<Reply> {
  const creating = 'create' in target;
  const body =
    `--cut\r\ncontent-type: application/json\r\n\r\n` +
    `${JSON.stringify(creating ? target.create : {})}\r\n` +
    `--cut\r\ncontent-type: ${mimeType}\r\n\r\n${content}\r\n--cut--`;
  return send(p, creating ? 'POST' : 'PATCH', `${UPLOAD}/files${creating ? '' : `/${target.id}`}`, {
    query: { uploadType: 'multipart', fields: FIELDS, ...drives },
    headers: { 'content-type': 'multipart/related; boundary=cut' },
    body,
  });
}

export const getFile = (p: Person, id: string, query: Query = {}) =>
  send(p, 'GET', `${DRIVE}/files/${id}`, { query: { ...drives, fields: FIELDS, ...query } });

export const readText = async (p: Person, id: string) =>
  (await getFile(p, id, { alt: 'media' })).body as string;

export const updateFile = (p: Person, id: string, json: JsonObject, query: Query = {}) =>
  send(p, 'PATCH', `${DRIVE}/files/${id}`, {
    query: { ...drives, fields: FIELDS, ...query },
    json,
  });

export const deleteFile = (p: Person, id: string) =>
  send(p, 'DELETE', `${DRIVE}/files/${id}`, { query: drives });

export const listFiles = (p: Person, q: string, query: Query = {}) =>
  send(p, 'GET', `${DRIVE}/files`, {
    query: {
      q: `${q} and trashed=false`,
      fields: `nextPageToken,files(${FIELDS})`,
      includeItemsFromAllDrives: true,
      ...drives,
      ...query,
    },
  });

export const listedNames = async (p: Person, q: string, query: Query = {}) =>
  ((await listFiles(p, q, query)).body.files as { name: string }[]).map((f) => f.name);

export const share = (p: Person, id: string, json: JsonObject, query: Query = {}) =>
  send(p, 'POST', `${DRIVE}/files/${id}/permissions`, {
    query: { ...drives, fields: '*', ...query },
    json,
  });

export const permissions = (p: Person, id: string) =>
  send(p, 'GET', `${DRIVE}/files/${id}/permissions`, { query: { ...drives, fields: '*' } });

export const unshare = (p: Person, id: string, permissionId: string) =>
  send(p, 'DELETE', `${DRIVE}/files/${id}/permissions/${permissionId}`, { query: drives });

export const generateIds = async (p: Person, count: number, query: Query = {}) =>
  (await send(p, 'GET', `${DRIVE}/files/generateIds`, { query: { count, ...query } })).body
    .ids as string[];

export const startToken = async (p: Person, query: Query = {}) =>
  (await send(p, 'GET', `${DRIVE}/changes/startPageToken`, { query: { ...drives, ...query } })).body
    .startPageToken as string;

export const changesSince = async (p: Person, token: string, query: Query = {}) =>
  (
    await send(p, 'GET', `${DRIVE}/changes`, {
      query: {
        pageToken: token,
        includeItemsFromAllDrives: true,
        fields: `nextPageToken,newStartPageToken,changes(changeType,removed,fileId,driveId,file(id,name,trashed))`,
        ...drives,
        ...query,
      },
    })
  ).body as {
    nextPageToken?: string;
    newStartPageToken?: string;
    changes: {
      changeType: string;
      removed: boolean;
      fileId?: string;
      driveId?: string;
      file?: { id: string; name: string; trashed: boolean };
    }[];
  };

export const startResumable = async (
  p: Person,
  json: Json,
  o: { id?: string; type?: string; size?: number } = {},
): Promise<Reply> =>
  send(p, o.id ? 'PATCH' : 'POST', `${UPLOAD}/files${o.id ? `/${o.id}` : ''}`, {
    query: { uploadType: 'resumable', fields: FIELDS, ...drives },
    headers: {
      'content-type': 'application/json',
      ...(o.type && { 'x-upload-content-type': o.type }),
      ...(o.size !== undefined && { 'x-upload-content-length': String(o.size) }),
    },
    body: JSON.stringify(json),
  });
