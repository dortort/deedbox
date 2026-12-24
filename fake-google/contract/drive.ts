import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  DRIVE,
  changesSince,
  createFile,
  createFolder,
  deleteFile,
  generateIds,
  getFile,
  listFiles,
  listedNames,
  permissions,
  putText,
  readText,
  send,
  share,
  startResumable,
  startToken,
  updateFile,
  type Target,
} from './client.ts';

const FOLDER = 'application/vnd.google-apps.folder';
const SHORTCUT = 'application/vnd.google-apps.shortcut';
const CHUNK = 256 * 1024;

/** What a real account can be asked with a drive.file token and without a Picker. */
export function driveContract(target: () => Target): void {
  const me = () => target().me;
  const other = () => target().other;
  const run = crypto.randomUUID();
  let root = '';

  const text = async (name: string, content = name, extra = {}) =>
    (await putText(me(), { create: { name, parents: [root], ...extra } }, content)).body;

  const put = (url: string, body: Uint8Array<ArrayBuffer> | null, range?: string) =>
    send(me(), 'PUT', url, {
      ...(body && { body }),
      ...(range && { headers: { 'content-range': range } }),
    });

  beforeAll(async () => {
    root = (await createFolder(me(), `Deedbox contract ${run}`)).body.id;
  });
  afterAll(async () => {
    await deleteFile(me(), root);
  });

  describe('files', () => {
    it('returns only the default fields unless asked for more', async () => {
      const { id } = await text('defaults');
      const { body } = await send(me(), 'GET', `${DRIVE}/files/${id}`);
      expect(Object.keys(body).toSorted()).toEqual(['id', 'kind', 'mimeType', 'name']);
    });

    it('needs fields for about.get and reports the account', async () => {
      expect((await send(me(), 'GET', `${DRIVE}/about`)).status).toBe(400);
      const query = { fields: 'user(permissionId),storageQuota(usage),canCreateDrives' };
      const { body } = await send(me(), 'GET', `${DRIVE}/about`, { query });
      expect(body).toEqual({
        user: { permissionId: expect.any(String) },
        storageQuota: { usage: expect.stringMatching(/^\d+$/) },
        canCreateDrives: expect.any(Boolean),
      });
    });

    it('stores bytes, checksums and the original file name', async () => {
      const file = await text('a.txt', 'hello', { originalFilename: 'scan 1.txt' });
      expect(file).toMatchObject({
        size: '5',
        md5Checksum: '5d41402abc4b2a76b9719d911017c592',
        sha256Checksum: '2cf24dba5fb0a30e26e83b2ac5b9e29e1b161e5c1fa7425e73043362938b9824',
        originalFilename: 'scan 1.txt',
        parents: [root],
        ownedByMe: true,
      });
      expect(await readText(me(), file.id)).toBe('hello');
    });

    it('answers a range request with 206', async () => {
      const { id } = await text('range', '0123456789');
      const query = { alt: 'media' };
      const headers = { range: 'bytes=2-4' };
      const part = await send(me(), 'GET', `${DRIVE}/files/${id}`, { query, headers });
      expect(part.status).toBe(206);
      expect(part.body).toBe('234');
    });

    it('moves headRevisionId with new content under the same ID', async () => {
      const file = await text('head', 'one');
      const next = (await putText(me(), { id: file.id }, 'two')).body;
      expect(next.id).toBe(file.id);
      expect(next.headRevisionId).not.toBe(file.headRevisionId);
      const renamed = (await updateFile(me(), file.id, { name: 'renamed' })).body;
      expect(renamed.headRevisionId).toBe(next.headRevisionId);
      expect(await readText(me(), file.id)).toBe('two');
    });

    it('creates with a generated ID once and answers 409 the second time', async () => {
      const [id] = await generateIds(me(), 1);
      const item = { id: id!, name: 'once', mimeType: FOLDER, parents: [root] };
      expect((await createFile(me(), item)).body.id).toBe(id);
      expect((await createFile(me(), item)).status).toBe(409);
      expect(await listedNames(me(), `'${root}' in parents and name='once'`)).toEqual(['once']);
    });

    it('refuses to write output-only fields and parents in an update', async () => {
      const { id } = await text('readonly');
      expect((await updateFile(me(), id, { size: '3' })).reason).toBe('fieldNotWritable');
      expect((await updateFile(me(), id, { parents: ['root'] })).reason).toBe('fieldNotWritable');
    });

    it('moves an item with addParents and removeParents', async () => {
      const [from, to] = [
        (await createFolder(me(), 'from', root)).body.id,
        (await createFolder(me(), 'to', root)).body.id,
      ];
      const { id } = (await createFile(me(), { name: 'mover', parents: [from] })).body;
      expect((await updateFile(me(), id, {}, { addParents: to })).reason).toBe('cannotAddParent');
      const move = { addParents: to, removeParents: from };
      expect((await updateFile(me(), id, {}, move)).body.parents).toEqual([to]);
    });

    it('takes at most 124 bytes for a tag and removes a tag set to null', async () => {
      const { id } = await text('tags', 'x', { appProperties: { a: '1', b: '2' } });
      const { body } = await updateFile(me(), id, {
        appProperties: { a: null, c: 'é'.repeat(61) },
      });
      expect(body.appProperties).toEqual({ b: '2', c: 'é'.repeat(61) });
      const long = { appProperties: { cc: 'é'.repeat(62) } };
      expect((await updateFile(me(), id, long)).status).toBe(400);
    });

    it('copies content and tags into a new file', async () => {
      const source = await text('source', 'copy me', { appProperties: { keep: '1', drop: '2' } });
      const { body } = await send(me(), 'POST', `${DRIVE}/files/${source.id}/copy`, {
        query: { fields: '*' },
        json: { name: 'the copy', parents: [root], appProperties: { drop: null, own: '3' } },
      });
      expect(body.id).not.toBe(source.id);
      expect(body).toMatchObject({ name: 'the copy', md5Checksum: source.md5Checksum });
      expect(body.appProperties).toEqual({ keep: '1', own: '3' });
      const folder = await send(me(), 'POST', `${DRIVE}/files/${root}/copy`, { json: {} });
      expect(folder.status).toBe(403);
    });

    it('keeps the target of a shortcut and has no content for one', async () => {
      const pointedAt = await text('target');
      const { body } = await createFile(me(), {
        name: 'pointer',
        mimeType: SHORTCUT,
        parents: [root],
        shortcutDetails: { targetId: pointedAt.id },
      });
      expect(body.shortcutDetails).toEqual({
        targetId: pointedAt.id,
        targetMimeType: 'text/plain',
      });
      expect((await getFile(me(), body.id, { alt: 'media' })).reason).toBe('fileNotDownloadable');
    });

    it('trashes a whole tree and restores it', async () => {
      const folder = (await createFolder(me(), 'bin', root)).body.id;
      const { id } = (await createFile(me(), { name: 'inside', parents: [folder] })).body;
      await updateFile(me(), folder, { trashed: true });
      expect((await getFile(me(), id)).body.trashed).toBe(true);
      expect(await listedNames(me(), `'${folder}' in parents`)).toEqual([]);
      await updateFile(me(), folder, { trashed: false });
      expect((await getFile(me(), id)).body.trashed).toBe(false);
    });

    it('deletes a tree for good and keeps its IDs taken', async () => {
      const [id] = await generateIds(me(), 1);
      const item = { id: id!, name: 'gone', mimeType: FOLDER, parents: [root] };
      await createFile(me(), item);
      const child = (await createFile(me(), { name: 'child', parents: [id!] })).body.id;
      expect((await deleteFile(me(), id!)).status).toBe(204);
      expect((await getFile(me(), child)).reason).toBe('notFound');
      expect((await createFile(me(), item)).status).toBe(409);
    });
  });

  describe('files.list', () => {
    it('finds items by tag, name, type, time and parent', async () => {
      const folder = (await createFolder(me(), 'queries', root)).body.id;
      const inside = `'${folder}' in parents`;
      await createFile(me(), {
        name: 'Passport of Ann',
        mimeType: 'image/png',
        parents: [folder],
        appProperties: { kind: 'file', vault: run },
      });
      await createFile(me(), { name: "Bob's will", parents: [folder] });
      const names = (q: string) => listedNames(me(), `${inside} and ${q}`, { orderBy: 'name' });
      const tag = `appProperties has { key='vault' and value='${run}' }`;
      expect(await names(tag)).toEqual(['Passport of Ann']);
      expect(await names(`(${tag} or name contains 'wil')`)).toEqual([
        "Bob's will",
        'Passport of Ann',
      ]);
      expect(await names(`not ${tag}`)).toEqual(["Bob's will"]);
      expect(await names(`name = 'Bob\\'s will'`)).toEqual(["Bob's will"]);
      expect(await names(`name contains 'port'`)).toEqual([]);
      expect(await names(`mimeType contains 'image/'`)).toEqual(['Passport of Ann']);
      expect(await names(`modifiedTime > '2000-01-01T00:00:00Z'`)).toHaveLength(2);
      expect((await listFiles(me(), 'name ~ 3')).status).toBe(400);
    });

    it('pages, and refuses a page token with another query', async () => {
      const folder = (await createFolder(me(), 'pages', root)).body.id;
      for (const name of ['1', '2', '3']) await createFile(me(), { name, parents: [folder] });
      const q = `'${folder}' in parents`;
      const query = { pageSize: 2, orderBy: 'name' };
      const first = (await listFiles(me(), q, query)).body;
      expect(first.files.map((f: { name: string }) => f.name)).toEqual(['1', '2']);
      const pageToken = first.nextPageToken;
      const second = (await listFiles(me(), q, { ...query, pageToken })).body;
      expect(second.files.map((f: { name: string }) => f.name)).toEqual(['3']);
      expect(second.nextPageToken).toBeUndefined();
      expect((await listFiles(me(), `name='1'`, { ...query, pageToken })).status).toBe(400);
    });
  });

  describe('app data', () => {
    it('is a space of its own that cannot be shared, moved or trashed', async () => {
      const name = `contract-${run}.json`;
      const { body } = await putText(me(), { create: { name, parents: ['appDataFolder'] } }, '{}');
      const mine = { spaces: 'appDataFolder' };
      expect(await listedNames(me(), `name='${name}'`, mine)).toEqual([name]);
      expect(await listedNames(me(), `name='${name}'`)).toEqual([]);
      const reason = 'notSupportedForAppDataFolderFiles';
      expect((await updateFile(me(), body.id, { trashed: true })).reason).toBe(reason);
      const anyone = { type: 'anyone', role: 'reader' };
      expect((await share(me(), body.id, anyone)).reason).toBe(reason);
      expect((await getFile(other(), body.id)).status).toBe(404);
      expect((await deleteFile(me(), body.id)).status).toBe(204);
    });

    it('takes only IDs generated for it', async () => {
      const [normal] = await generateIds(me(), 1);
      const [own] = await generateIds(me(), 1, { space: 'appDataFolder' });
      const create = (id: string) =>
        createFile(me(), { id, name: 'x', parents: ['appDataFolder'] });
      expect((await create(normal!)).status).toBe(400);
      expect((await create(own!)).status).toBe(200);
      await deleteFile(me(), own!);
    });
  });

  describe('changes', () => {
    it('reports edits, trash and deletion, one entry for each item', async () => {
      const token = await startToken(me());
      const { id } = await text('feed');
      await updateFile(me(), id, { name: 'feed 2' });
      const seen = async () => {
        const { changes } = await changesSince(me(), token);
        return changes.filter((c) => c.fileId === id);
      };
      expect(await seen()).toMatchObject([{ removed: false, file: { name: 'feed 2' } }]);
      await updateFile(me(), id, { trashed: true });
      expect(await seen()).toMatchObject([{ removed: false, file: { trashed: true } }]);
      await deleteFile(me(), id);
      const [entry] = await seen();
      expect(entry).toMatchObject({ removed: true });
      expect(entry).not.toHaveProperty('file');
    });

    it('pages to a new start token and refuses a token it never issued', async () => {
      let token: string | undefined = await startToken(me());
      const ids = [(await text('c1')).id, (await text('c2')).id];
      const found: (string | undefined)[] = [];
      for (;;) {
        const page = await changesSince(me(), token!, { pageSize: 1 });
        found.push(...page.changes.map((c) => c.fileId));
        if (page.newStartPageToken) break;
        token = page.nextPageToken;
      }
      expect(found).toEqual(expect.arrayContaining(ids));
      const query = { pageToken: 'nonsense' };
      expect((await send(me(), 'GET', `${DRIVE}/changes`, { query })).status).toBe(400);
    });
  });

  describe('revisions', () => {
    it('lists them, and gives out an old one only when it is kept forever', async () => {
      const { id } = await text('history', 'one');
      await putText(me(), { id }, 'two');
      const url = `${DRIVE}/files/${id}/revisions`;
      const { revisions } = (await send(me(), 'GET', url)).body;
      expect(revisions).toHaveLength(2);
      const old = `${url}/${revisions[0].id}`;
      const query = { alt: 'media' };
      expect((await send(me(), 'GET', old, { query })).status).toBe(403);
      expect((await send(me(), 'PATCH', old, { json: { keepForever: true } })).status).toBe(200);
      expect((await send(me(), 'GET', old, { query })).body).toBe('one');
      const clear = await send(me(), 'PATCH', old, { json: { keepForever: false } });
      expect(clear.reason).toBe('illegalKeepForeverModification');
      expect((await send(me(), 'DELETE', old)).status).toBe(204);
      const last = `${url}/${revisions[1].id}`;
      expect((await send(me(), 'DELETE', last)).status).toBe(400);
    });
  });

  describe('resumable upload', () => {
    const bytes = new Uint8Array(CHUNK * 2 + 5).map((_, i) => i % 251);
    const start = async (name: string) => {
      const o = { type: 'application/pdf', size: bytes.length };
      const reply = await startResumable(me(), { name, parents: [root] }, o);
      expect(reply.status).toBe(200);
      return reply.headers.get('location')!;
    };

    it('takes the whole file in one PUT', async () => {
      const { status, body } = await put(await start('whole.pdf'), bytes);
      expect(status).toBe(200);
      expect(body).toMatchObject({
        name: 'whole.pdf',
        mimeType: 'application/pdf',
        size: String(bytes.length),
      });
    });

    it('answers 308 with the range it holds until the last byte is in', async () => {
      const url = await start('parts.pdf');
      const all = bytes.length;
      const empty = await put(url, null, `bytes */${all}`);
      expect(empty.status).toBe(308);
      expect(empty.headers.get('range')).toBeNull();
      const first = await put(url, bytes.slice(0, CHUNK), `bytes 0-${CHUNK - 1}/${all}`);
      expect(first.status).toBe(308);
      expect(first.headers.get('range')).toBe(`bytes=0-${CHUNK - 1}`);
      const rest = await put(url, bytes.slice(CHUNK), `bytes ${CHUNK}-${all - 1}/${all}`);
      expect(rest.body.size).toBe(String(all));
      expect((await put(url, null, `bytes */${all}`)).body.id).toBe(rest.body.id);
    });

    it('replaces the content of a file and moves its head', async () => {
      const file = await text('replaced');
      const start2 = await startResumable(me(), {}, { id: file.id, type: 'image/png' });
      const { body } = await put(start2.headers.get('location')!, bytes);
      expect(body.id).toBe(file.id);
      expect(body.headRevisionId).not.toBe(file.headRevisionId);
      expect(body.mimeType).toBe('image/png');
    });

    it('answers 409 at the start when the ID is taken', async () => {
      const [id] = await generateIds(me(), 1);
      await createFile(me(), { id: id!, name: 'taken', parents: [root] });
      expect((await startResumable(me(), { id: id!, name: 'again' })).status).toBe(409);
    });

    it('answers 404 for a session it does not know', async () => {
      const url = new URL(await start('lost'));
      url.searchParams.set('upload_id', 'nonsense');
      expect((await put(url.href, bytes)).status).toBe(404);
    });
  });

  describe('a second person', () => {
    it('sees nothing of a shared file until they open it with the app', async () => {
      const { id } = await text('shared');
      expect((await getFile(other(), id)).status).toBe(404);
      const grant = { type: 'user', role: 'writer', emailAddress: other().email };
      const { body } = await share(me(), id, grant);
      expect(body).toMatchObject({ type: 'user', role: 'writer' });
      expect([403, 404]).toContain((await getFile(other(), id)).status);
      expect([403, 404]).toContain((await updateFile(other(), id, { name: 'x' })).status);
      expect(await listedNames(other(), `name='shared'`)).toEqual([]);
      const listed = (await permissions(me(), id)).body.permissions;
      expect(listed.map((p: { role: string }) => p.role).toSorted()).toEqual(['owner', 'writer']);
    });
  });
}
