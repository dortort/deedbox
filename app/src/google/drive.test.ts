import { describe, expect, it } from 'vitest';
import { deferred, settle } from '../core/testing.ts';
import { createDrive, ITEM_FIELDS } from './drive.ts';
import type { DriveItem } from './drive.ts';
import { GoogleError } from './http.ts';
import type { GoogleRequest, Http } from './http.ts';

const API = 'https://www.googleapis.com/drive/v3';

function setup(...answers: unknown[]) {
  const sent: GoogleRequest[] = [];
  const json = async (r: GoogleRequest) => {
    sent.push(r);
    const answer = answers.shift();
    if (answer instanceof Error) throw answer;
    return answer;
  };
  const blob = async (r: GoogleRequest) => {
    sent.push(r);
    return new Blob(['content']);
  };
  const send = async (r: GoogleRequest) => {
    sent.push(r);
    return new Response('content');
  };
  return { drive: createDrive({ json, blob, send } as unknown as Http), sent };
}

async function all<T>(items: AsyncIterable<T>): Promise<T[]> {
  const found: T[] = [];
  for await (const item of items) found.push(item);
  return found;
}

describe('list', () => {
  it('follows pages and leaves out the trash', async () => {
    const { drive, sent } = setup(
      { files: [{ id: 'a' }], nextPageToken: 'p2' },
      { files: [{ id: 'b' }] },
    );
    const found = await all(drive.list("name='x' or name='y'", { orderBy: 'name' }));
    expect(found.map(({ id }) => id)).toEqual(['a', 'b']);
    expect(sent[0]?.query).toMatchObject({
      q: "(name='x' or name='y') and trashed=false",
      corpora: 'user',
      spaces: 'drive',
      orderBy: 'name',
      supportsAllDrives: true,
      includeItemsFromAllDrives: true,
      fields: `nextPageToken,files(${ITEM_FIELDS})`,
    });
    expect(sent[1]?.query).toMatchObject({ pageToken: 'p2' });
  });

  it('searches the trash when asked to', async () => {
    const { drive, sent } = setup({ files: [] });
    await all(drive.list("name='x'", { trashed: true }));
    expect(sent[0]?.query).toMatchObject({ q: "(name='x') and trashed=true" });
  });

  it('searches one shared drive or the app-data folder', async () => {
    const { drive, sent } = setup({ files: [] }, {});
    await all(drive.list('', { driveId: 'd' }));
    await all(drive.list('', { space: 'appDataFolder' }));
    expect(sent[0]?.query).toMatchObject({ q: 'trashed=false', corpora: 'drive', driveId: 'd' });
    expect(sent[1]?.query).toMatchObject({ corpora: 'user', spaces: 'appDataFolder' });
  });
});

describe('create', () => {
  const item = { id: 'x', name: 'n', parents: ['p'] };

  it.each(['createFolder', 'createText', 'createShortcut', 'copy'] as const)(
    '%s returns the existing item when the ID was used before',
    async (method) => {
      const { drive, sent } = setup(new GoogleError('conflict', 409, ''), { id: 'x' });
      const create = {
        createFolder: () => drive.createFolder(item),
        createText: () => drive.createText(item, 'text'),
        createShortcut: () => drive.createShortcut(item, 'target'),
        copy: () => drive.copy('from', item),
      }[method];
      expect(await create()).toEqual({ id: 'x' });
      expect(sent[1]?.url).toBe(`${API}/files/x`);
    },
  );

  it('passes on a conflict without an ID, and every other error', async () => {
    const { drive } = setup(
      new GoogleError('conflict', 409, ''),
      new GoogleError('quota', 403, 'storageQuotaExceeded'),
    );
    await expect(drive.createFolder({ name: 'n', parents: ['p'] })).rejects.toMatchObject({
      kind: 'conflict',
    });
    await expect(drive.createFolder(item)).rejects.toMatchObject({ kind: 'quota' });
  });

  it('sends metadata and text in one multipart body', async () => {
    const { drive, sent } = setup({ id: 'x' }, { id: 'x' });
    await drive.createText({ ...item, mimeType: 'application/json' }, '{"a":"é"}');
    await drive.replaceText('x', '{}', 'application/json');
    const [create, replace] = sent;
    expect(create).toMatchObject({
      method: 'POST',
      url: 'https://www.googleapis.com/upload/drive/v3/files',
      query: { uploadType: 'multipart' },
    });
    const type = create?.headers?.['Content-Type'] ?? '';
    const boundary = type.replace('multipart/related; boundary=', '');
    const parts = (typeof create?.body === 'string' ? create.body : '').split(`--${boundary}`);
    expect(parts[1]).toContain('\r\n\r\n{"id":"x","name":"n","parents":["p"]');
    expect(parts[2]).toContain('application/json; charset=UTF-8\r\n\r\n{"a":"é"}\r\n');
    expect(parts[3]).toBe('--');
    expect(replace).toMatchObject({
      method: 'PATCH',
      url: 'https://www.googleapis.com/upload/drive/v3/files/x',
    });
  });

  it('names the shortcut target and the folder type', async () => {
    const { drive, sent } = setup({}, {});
    await drive.createShortcut(item, 'target');
    await drive.createFolder(item);
    expect(sent[0]?.json).toMatchObject({
      mimeType: 'application/vnd.google-apps.shortcut',
      shortcutDetails: { targetId: 'target' },
    });
    expect(sent[1]?.json).toMatchObject({ mimeType: 'application/vnd.google-apps.folder' });
  });
});

it('moves with parameters and changes the rest in the body', async () => {
  const { drive, sent } = setup({});
  await drive.update('x', {
    addParents: ['a', 'b'],
    removeParents: ['c'],
    trashed: false,
    appProperties: { k: null },
  });
  expect(sent[0]).toMatchObject({
    method: 'PATCH',
    query: { addParents: 'a,b', removeParents: 'c' },
    json: { trashed: false, appProperties: { k: null } },
  });
});

it('reads content, or one revision of it', async () => {
  const { drive, sent } = setup();
  await drive.content('x');
  await drive.content('x', { revisionId: 'r', signal: new AbortController().signal });
  expect(sent[0]).toMatchObject({ url: `${API}/files/x`, query: { alt: 'media' } });
  expect(sent[1]).toMatchObject({ url: `${API}/files/x/revisions/r`, query: { alt: 'media' } });
  expect(sent[1]?.signal).toBeDefined();
});

it('reads content from a certain byte on', async () => {
  const { drive, sent } = setup();
  drive.setResourceKeys(new Map([['x', 'key']]));
  await drive.read('x', { signal: new AbortController().signal });
  await drive.read('x', { from: 5 });
  const key = { 'X-Goog-Drive-Resource-Keys': 'x/key' };
  expect(sent[0]).toMatchObject({ url: `${API}/files/x`, query: { alt: 'media' } });
  expect(sent[0]?.signal).toBeDefined();
  expect(sent.map(({ headers }) => headers)).toEqual([key, { ...key, Range: 'bytes=5-' }]);
});

it('sends the resource key of a file with requests for that file only', async () => {
  const { drive, sent } = setup({}, {}, {});
  drive.setResourceKeys(new Map([['x', 'key']]));
  await drive.get('x');
  await drive.get('y');
  await drive.replaceText('x', '', 'text/plain');
  const keys = sent.map((r) => r.headers?.['X-Goog-Drive-Resource-Keys']);
  expect(keys).toEqual(['x/key', undefined, 'x/key']);
});

it('reads changes, without entries about the shared drive itself', async () => {
  const { drive, sent } = setup(
    { startPageToken: '7' },
    {
      changes: [
        { changeType: 'drive', removed: false },
        { changeType: 'file', fileId: 'a', removed: true },
      ],
      nextPageToken: '8',
    },
    { newStartPageToken: '9' },
  );
  expect(await drive.startPageToken('d')).toBe('7');
  expect(await drive.changes('7', 'd')).toEqual({
    changes: [{ fileId: 'a', removed: true }],
    next: '8',
  });
  expect(await drive.changes('8')).toEqual({ changes: [], newStart: '9' });
  expect(sent[1]?.query).toMatchObject({ pageToken: '7', driveId: 'd' });
});

it('about, ids, delete and revisions use their endpoints', async () => {
  const { drive, sent } = setup({}, { ids: ['a', 'b'] }, undefined, { revisions: [{ id: 'r' }] });
  await drive.about();
  expect(await drive.ids(2, 'appDataFolder')).toEqual(['a', 'b']);
  await drive.delete('x');
  expect(await drive.revisions('x')).toEqual([{ id: 'r' }]);
  await drive.keepRevision('x', 'r', true);
  await drive.deleteRevision('x', 'r');
  expect(sent.map((r) => `${r.method ?? 'GET'} ${r.url.slice(API.length)}`)).toEqual([
    'GET /about',
    'GET /files/generateIds',
    'DELETE /files/x',
    'GET /files/x/revisions',
    'PATCH /files/x/revisions/r',
    'DELETE /files/x/revisions/r',
  ]);
  expect(sent[1]?.query).toEqual({ count: 2, space: 'appDataFolder' });
  expect(sent[4]?.json).toEqual({ keepForever: true });
});

const entry = (id: string, ...inherited: boolean[]) => ({
  id,
  type: 'user',
  role: 'writer',
  permissionDetails: inherited.map((value) => ({ inherited: value })),
});

describe('permissions', () => {
  it('calls a permission inherited only when it has no direct part', async () => {
    const { drive } = setup({
      permissions: [entry('a', true), entry('b', true, false), entry('c')],
    });
    const found = await drive.permissions.list('x');
    expect(found.map(({ inherited }) => inherited)).toEqual([true, false, false]);
    expect(found[0]).toEqual({ id: 'a', type: 'user', role: 'writer', inherited: true });
  });

  it('sends mail options for people and none for a link', async () => {
    const { drive, sent } = setup({}, {}, {});
    const person = { type: 'user', role: 'reader', emailAddress: 'b@example.com' } as const;
    await drive.permissions.create('x', { ...person, emailMessage: 'hi' });
    await drive.permissions.create('x', { ...person, emailMessage: 'hi', notify: false });
    await drive.permissions.create('x', { type: 'anyone', role: 'reader' });
    expect(sent[0]?.query).toMatchObject({ sendNotificationEmail: true, emailMessage: 'hi' });
    expect(sent[0]?.json).toEqual(person);
    expect(sent[1]?.query).toMatchObject({ sendNotificationEmail: false, emailMessage: undefined });
    expect(sent[2]?.query).not.toHaveProperty('sendNotificationEmail');
  });

  it('clears an expiry with the parameter and sets one in the body', async () => {
    const { drive, sent } = setup({}, {});
    await drive.permissions.update('x', 'p', { expirationTime: null });
    await drive.permissions.update('x', 'p', { role: 'reader', expirationTime: '2027-01-01' });
    expect(sent[0]?.query).toMatchObject({ removeExpiration: true });
    expect(sent[0]?.json).toEqual({});
    expect(sent[1]?.query?.['removeExpiration']).toBeUndefined();
    expect(sent[1]?.json).toEqual({ role: 'reader', expirationTime: '2027-01-01' });
  });

  it('writes to one item in sequence, also after a failure, and to others at once', async () => {
    const gates = [deferred(), deferred(), deferred()];
    const sent: string[] = [];
    const json = async (r: GoogleRequest) => {
      sent.push(r.url.slice(API.length));
      await gates[sent.length - 1]?.promise;
      return {};
    };
    const { permissions } = createDrive({ json } as unknown as Http);
    const first = permissions.delete('x', '1');
    const second = permissions.delete('x', '2');
    const other = permissions.delete('y', '3');
    await settle();
    expect(sent).toEqual(['/files/x/permissions/1', '/files/y/permissions/3']);
    gates[0]?.reject(new Error('no'));
    await expect(first).rejects.toThrow('no');
    gates[1]?.resolve();
    gates[2]?.resolve();
    await Promise.all([second, other]);
    expect(sent[2]).toBe('/files/x/permissions/2');
  });
});

it('ITEM_FIELDS asks for every field of DriveItem', () => {
  const item: Required<DriveItem> = {
    id: '',
    name: '',
    originalFilename: '',
    mimeType: '',
    parents: [],
    appProperties: {},
    size: '',
    md5Checksum: '',
    sha256Checksum: '',
    headRevisionId: '',
    createdTime: '',
    modifiedTime: '',
    trashed: false,
    ownedByMe: true,
    owners: [],
    lastModifyingUser: { displayName: '', permissionId: '' },
    driveId: '',
    webViewLink: '',
    thumbnailLink: '',
    shortcutDetails: { targetId: '', targetMimeType: '' },
    capabilities: {
      canEdit: true,
      canTrash: true,
      canDelete: true,
      canShare: true,
      canAddChildren: true,
    },
    permissionIds: [],
    hasAugmentedPermissions: false,
    inheritedPermissionsDisabled: false,
  };
  expect(
    ITEM_FIELDS.replace(/\(.*?\)/, '')
      .split(',')
      .toSorted(),
  ).toEqual(Object.keys(item).toSorted());
});
