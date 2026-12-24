// Run with `node fake-google/trim-discovery.ts` when the app needs a method or field the fake lacks.

import { mkdir, writeFile } from 'node:fs/promises';
import type { Discovery, Method, Param, Schema } from './schema.ts';

interface RawMethod {
  id: string;
  httpMethod: string;
  path: string;
  scopes?: string[];
  parameters?: Record<string, Param>;
  request?: Schema;
  response?: Schema;
  mediaUpload?: unknown;
}
interface RawResource {
  methods?: Record<string, RawMethod>;
  resources?: Record<string, RawResource>;
}
interface RawDiscovery extends RawResource {
  revision: string;
  rootUrl: string;
  servicePath: string;
  schemas: Record<string, Schema>;
}

interface Selection {
  url: string;
  /** Method ID without the API name, and the query parameters the fake gives a meaning to. */
  methods: Record<string, string>;
  /** Schemas cut down to the properties the fake fills in. Others are kept whole. */
  schemas: Record<string, string>;
}

const selections: Record<string, Selection> = {
  drive: {
    url: 'https://www.googleapis.com/discovery/v1/apis/drive/v3/rest',
    methods: {
      'about.get': '',
      'changes.getStartPageToken': 'driveId supportsAllDrives',
      'changes.list':
        'driveId includeItemsFromAllDrives includeRemoved pageSize pageToken spaces supportsAllDrives',
      'drives.create': 'requestId',
      'drives.delete': '',
      'drives.get': '',
      'drives.list': 'pageSize pageToken',
      'drives.update': '',
      'files.copy': 'keepRevisionForever supportsAllDrives',
      'files.create': 'keepRevisionForever supportsAllDrives',
      'files.delete': 'supportsAllDrives',
      'files.generateIds': 'count space type',
      'files.get': 'supportsAllDrives',
      'files.list':
        'corpora driveId includeItemsFromAllDrives orderBy pageSize pageToken q spaces supportsAllDrives',
      'files.update': 'addParents keepRevisionForever removeParents supportsAllDrives',
      'permissions.create': 'emailMessage sendNotificationEmail supportsAllDrives',
      'permissions.delete': 'supportsAllDrives',
      'permissions.get': 'supportsAllDrives',
      'permissions.list': 'pageSize pageToken supportsAllDrives',
      'permissions.update': 'removeExpiration supportsAllDrives',
      'revisions.delete': '',
      'revisions.get': '',
      'revisions.list': 'pageSize pageToken',
      'revisions.update': '',
    },
    schemas: {
      About: 'kind user storageQuota canCreateDrives',
      Change: 'kind changeType time removed fileId file driveId',
      Drive: 'kind id name createdTime restrictions',
      File:
        'kind id name description originalFilename mimeType parents properties appProperties size ' +
        'md5Checksum sha256Checksum headRevisionId version createdTime modifiedTime trashed ' +
        'explicitlyTrashed ownedByMe owners lastModifyingUser driveId webViewLink webContentLink ' +
        'thumbnailLink hasThumbnail shortcutDetails capabilities permissionIds permissions ' +
        'hasAugmentedPermissions inheritedPermissionsDisabled isAppAuthorized shared ' +
        'writersCanShare spaces',
      'File.capabilities':
        'canAddChildren canCopy canDelete canDisableInheritedPermissions canDownload canEdit ' +
        'canEnableInheritedPermissions canListChildren canModifyContent ' +
        'canMoveItemOutOfDrive canMoveItemWithinDrive canReadRevisions canRename canShare ' +
        'canTrash canUntrash',
      'File.shortcutDetails': 'targetId targetMimeType',
      FileList: 'kind files nextPageToken incompleteSearch',
      Permission:
        'kind id type role emailAddress displayName expirationTime allowFileDiscovery view ' +
        'inheritedPermissionsDisabled permissionDetails',
      'Drive.restrictions':
        'domainUsersOnly driveMembersOnly sharingFoldersRequiresOrganizerPermission',
      Revision:
        'kind id mimeType modifiedTime keepForever lastModifyingUser originalFilename size md5Checksum',
      User: 'kind displayName me permissionId emailAddress photoLink',
    },
  },
  calendar: {
    url: 'https://www.googleapis.com/discovery/v1/apis/calendar/v3/rest',
    methods: {
      'calendarList.list': '',
      'calendars.delete': '',
      'calendars.get': '',
      'calendars.insert': '',
      'calendars.patch': '',
      'events.delete': 'sendUpdates',
      'events.get': '',
      'events.insert': 'sendUpdates',
      'events.instances': 'maxResults pageToken timeMax timeMin',
      'events.list':
        'maxResults orderBy pageToken privateExtendedProperty showDeleted singleEvents timeMax timeMin updatedMin',
      'events.patch': 'sendUpdates',
      'events.update': 'sendUpdates',
    },
    schemas: {
      Calendar: 'kind id summary description timeZone',
      CalendarList: 'kind items',
      CalendarListEntry: 'kind id summary description timeZone accessRole primary',
      Event:
        'kind id status htmlLink created updated summary description start end recurrence ' +
        'recurringEventId originalStartTime transparency visibility iCalUID sequence reminders ' +
        'extendedProperties source',
      Events: 'kind summary description updated timeZone accessRole nextPageToken items',
    },
  },
  gmail: {
    url: 'https://gmail.googleapis.com/$discovery/rest?version=v1',
    methods: {
      'users.getProfile': '',
      'users.messages.attachments.get': '',
      'users.messages.get': 'format',
      'users.messages.list': 'includeSpamTrash maxResults pageToken q',
    },
    schemas: {
      Message: 'id threadId labelIds snippet historyId internalDate sizeEstimate payload',
    },
  },
};

const words = (s: string) => s.split(' ').filter(Boolean);

function* methodsOf(r: RawResource): Generator<RawMethod> {
  yield* Object.values(r.methods ?? {});
  for (const child of Object.values(r.resources ?? {})) yield* methodsOf(child);
}

function pick<T>(from: Record<string, T>, names: string[], where: string): Record<string, T> {
  return Object.fromEntries(
    names.map((name) => {
      const value = from[name];
      if (value === undefined) throw new Error(`${where}.${name} is not in the discovery document`);
      return [name, value];
    }),
  );
}

function trimSchema(s: Schema, path: string, keep: Record<string, string>): Schema {
  const names = keep[path];
  const properties =
    s.properties && (names ? pick(s.properties, words(names), path) : s.properties);
  return {
    ...(s.$ref && { $ref: s.$ref }),
    ...(s.type && { type: s.type }),
    ...(s.format && { format: s.format }),
    ...(s.enum && { enum: s.enum }),
    ...(s.items && { items: trimSchema(s.items, `${path}[]`, keep) }),
    ...(s.additionalProperties && {
      additionalProperties: trimSchema(s.additionalProperties, `${path}.*`, keep),
    }),
    ...(properties && {
      properties: Object.fromEntries(
        Object.entries(properties).map(([k, v]) => [k, trimSchema(v, `${path}.${k}`, keep)]),
      ),
    }),
  };
}

function refs(s: Schema): string[] {
  return [
    ...(s.$ref ? [s.$ref] : []),
    ...(s.items ? refs(s.items) : []),
    ...(s.additionalProperties ? refs(s.additionalProperties) : []),
    ...Object.values(s.properties ?? {}).flatMap(refs),
  ];
}

function trimParam(p: Param): Param {
  return {
    type: p.type,
    ...(p.enum && { enum: p.enum }),
    ...(p.repeated && { repeated: true }),
    ...(p.required && { required: true }),
  };
}

function trim(api: string, raw: RawDiscovery, selection: Selection): Discovery {
  const all = new Map([...methodsOf(raw)].map((m) => [m.id.slice(api.length + 1), m]));
  const methods: Record<string, Method> = {};
  const wanted: string[] = [];
  for (const [id, params] of Object.entries(selection.methods)) {
    const m = all.get(id);
    if (!m) throw new Error(`${api}.${id} is not in the discovery document`);
    methods[id] = {
      verb: m.httpMethod,
      path: m.path,
      scopes: m.scopes ?? [],
      params: Object.fromEntries(
        Object.entries(pick(m.parameters ?? {}, words(params), id)).map(([k, p]) => [
          k,
          trimParam(p),
        ]),
      ),
      ...(m.request?.$ref && { request: m.request.$ref }),
      ...(m.response?.$ref && { response: m.response.$ref }),
      ...(m.mediaUpload ? { upload: true as const } : {}),
    };
    wanted.push(...[m.request, m.response].flatMap((s) => (s ? refs(s) : [])));
  }
  const schemas: Record<string, Schema> = {};
  for (let name = wanted.pop(); name; name = wanted.pop()) {
    if (schemas[name]) continue;
    const schema = trimSchema(raw.schemas[name]!, name, selection.schemas);
    schemas[name] = schema;
    wanted.push(...refs(schema));
  }
  return {
    revision: raw.revision,
    base: `${raw.rootUrl}${raw.servicePath}`,
    methods,
    schemas: Object.fromEntries(Object.entries(schemas).toSorted(([a], [b]) => (a < b ? -1 : 1))),
  };
}

const out = new URL('./discovery/', import.meta.url);
await mkdir(out, { recursive: true });
for (const [api, selection] of Object.entries(selections)) {
  const response = await fetch(selection.url);
  if (!response.ok) throw new Error(`${selection.url} answered ${response.status}`);
  const doc = trim(api, (await response.json()) as RawDiscovery, selection);
  await writeFile(new URL(`${api}.json`, out), `${JSON.stringify(doc, null, 2)}\n`);
  console.log(`${api} ${doc.revision}: ${Object.keys(doc.methods).length} methods`);
}
