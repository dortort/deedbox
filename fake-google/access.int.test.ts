import { describe, expect, it } from 'vitest';
import {
  DRIVE,
  changesSince,
  createFile,
  createFolder,
  deleteFile,
  getFile,
  listFiles,
  listedNames,
  permissions,
  putText,
  readText,
  send,
  share,
  startToken,
  unshare,
  updateFile,
} from './contract/client.ts';
import { DAY, world } from './test/world.ts';

const household = async (o: { workspace?: boolean } = {}) => {
  const w = world();
  const ann = w.person('ann@gmail.com', o);
  const bob = w.person('bob@gmail.com');
  const root = (await createFolder(ann, 'Household')).body.id as string;
  const folder = (await createFolder(ann, 'Finance', root)).body.id as string;
  const file = (await putText(ann, { create: { name: 'deed', parents: [folder] } }, 'the deed'))
    .body.id as string;
  const invite = (id: string, role: string, extra = {}, query = {}) =>
    share(ann, id, { type: 'user', role, emailAddress: bob.email, ...extra }, query);
  return { w, ann, bob, root, folder, file, invite };
};

describe('access of a person', () => {
  it('is inherited from a parent folder, and the app still needs a grant for each file', async () => {
    const { w, bob, root, folder, file, invite } = await household();
    await invite(root, 'writer');
    expect(await listedNames(bob, `name contains ''`)).toEqual([]);
    w.google.grant(bob.user, [folder]);
    expect(await listedNames(bob, `'${folder}' in parents`)).toEqual([]);
    expect((await getFile(bob, file)).reason).toBe('notFound');
    expect((await updateFile(bob, file, { name: 'x' })).reason).toBe('appNotAuthorizedToFile');
    w.google.grant(bob.user, [file]);
    expect(await listedNames(bob, `'${folder}' in parents`)).toEqual(['deed']);
    expect(await readText(bob, file)).toBe('the deed');
  });

  it('makes the creator own a file in a folder of someone else, who then cannot trash it', async () => {
    const { w, ann, bob, root, invite } = await household();
    await invite(root, 'writer');
    w.google.grant(bob.user, [root]);
    const { id } = (await createFile(bob, { name: 'by bob', parents: [root] })).body;
    expect(w.google.files.get(id)?.owner).toBe(bob.id);
    expect((await getFile(ann, id)).status).toBe(404);
    w.google.grant(ann.user, [id]);
    const { capabilities } = (await getFile(ann, id)).body;
    expect(capabilities).toMatchObject({ canEdit: true, canTrash: false, canDelete: false });
    expect((await updateFile(ann, id, { trashed: true })).reason).toBe(
      'insufficientFilePermissions',
    );
    await updateFile(ann, root, { trashed: true });
    expect((await getFile(bob, id)).body.trashed).toBe(true);
    await deleteFile(ann, root);
    expect((await getFile(bob, id)).body).toMatchObject({ trashed: false, name: 'by bob' });
  });

  it('refuses a reader every write and the list of who has access', async () => {
    const { w, bob, file, invite } = await household();
    await invite(file, 'reader');
    w.google.grant(bob.user, [file]);
    const refused = 'insufficientFilePermissions';
    expect((await updateFile(bob, file, { name: 'x' })).reason).toBe(refused);
    expect((await putText(bob, { id: file }, 'x')).reason).toBe(refused);
    expect((await permissions(bob, file)).reason).toBe(refused);
    expect((await share(bob, file, { type: 'anyone', role: 'reader' })).reason).toBe(refused);
    const { body } = await getFile(bob, file);
    expect(body).not.toHaveProperty('permissionIds');
    expect(body).not.toHaveProperty('parents');
    expect((await send(bob, 'GET', `${DRIVE}/files/${file}/revisions`)).reason).toBe(refused);
  });

  it('ends with the root permission, except where a direct grant remains', async () => {
    const { ann, bob, w, root, folder, file, invite } = await household();
    await invite(root, 'writer');
    await invite(file, 'reader');
    w.google.grant(bob.user, [folder, file]);
    expect((await unshare(ann, folder, bob.id)).reason).toBe('cannotModifyInheritedPermission');
    expect((await unshare(ann, root, bob.id)).status).toBe(204);
    expect((await getFile(bob, folder)).status).toBe(404);
    expect((await getFile(bob, file)).body.capabilities.canEdit).toBe(false);
    await unshare(ann, file, bob.id);
    expect((await getFile(bob, file)).status).toBe(404);
  });

  it('shows where each permission comes from', async () => {
    const { ann, bob, root, file, invite } = await household();
    await invite(root, 'reader');
    await invite(file, 'writer');
    const list = (await permissions(ann, file)).body.permissions;
    expect(list.find((p: { id: string }) => p.id === bob.id)).toMatchObject({
      role: 'writer',
      emailAddress: bob.email,
      permissionDetails: [
        { role: 'reader', inherited: true, inheritedFrom: root },
        { role: 'writer', inherited: false },
      ],
    });
    expect((await getFile(ann, file)).body.permissionIds.toSorted()).toEqual(
      [ann.id, bob.id].toSorted(),
    );
  });

  it('is cut to metadata by a folder with limited access', async () => {
    const { ann, bob, w, root, folder, file, invite } = await household();
    await invite(root, 'writer');
    w.google.grant(bob.user, [folder, file]);
    await updateFile(ann, folder, { inheritedPermissionsDisabled: true });
    expect((await getFile(bob, folder)).body.capabilities).toMatchObject({
      canListChildren: false,
      canEdit: false,
    });
    expect((await getFile(bob, file)).status).toBe(404);
    expect(await listedNames(bob, `'${folder}' in parents`)).toEqual([]);
    const entry = (await permissions(ann, folder)).body.permissions.find(
      (p: { id: string }) => p.id === bob.id,
    );
    expect(entry).toMatchObject({ role: 'reader', view: 'metadata' });
    await invite(folder, 'reader');
    expect((await getFile(bob, file)).status).toBe(200);
  });
});

describe('sharing', () => {
  it('notifies people by default, with the message', async () => {
    const { w, bob, root, invite } = await household();
    await invite(root, 'writer', {}, { emailMessage: 'Open the app' });
    expect(w.google.outbox).toEqual([{ to: bob.email, fileId: root, message: 'Open the app' }]);
    await invite(root, 'reader', {}, { sendNotificationEmail: false });
    expect(w.google.outbox).toHaveLength(1);
    const silent = { sendNotificationEmail: false, emailMessage: 'x' };
    expect((await invite(root, 'reader', {}, silent)).reason).toBe('emailMessage');
  });

  it('shares and still answers 400 when the mail cannot be delivered', async () => {
    const { ann, root } = await household();
    const grant = { type: 'user', role: 'reader', emailAddress: 'bob@nowhere.invalid' };
    const reply = await share(ann, root, grant);
    expect(reply.reason).toBe('invalidSharingRequest');
    expect(reply.body.error.message).toContain('successfully shared');
    expect((await permissions(ann, root)).body.permissions).toHaveLength(2);
  });

  it('invites an address without an account, whose access waits for them', async () => {
    const { ann, w, root } = await household();
    const grant = { type: 'user', role: 'reader', emailAddress: 'carol@gmail.com' };
    expect((await share(ann, root, grant, { sendNotificationEmail: false })).status).toBe(400);
    const { body } = await share(ann, root, grant);
    const carol = w.person('Carol@gmail.com');
    expect(body.id).toBe(carol.id);
    w.google.grant(carol.user, [root]);
    expect((await getFile(carol, root)).status).toBe(200);
  });

  it('opens a file to anyone with the link, by API key and without a token', async () => {
    const { ann, w, file } = await household();
    const anonymous = {
      fetch: (i: string | URL | Request, o?: RequestInit) => w.google.handle(new Request(i, o)),
    };
    const read = () => getFile(anonymous, file, { alt: 'media', key: 'k' });
    expect((await read()).status).toBe(404);
    const anyone = { type: 'anyone', role: 'reader' };
    expect((await share(ann, file, anyone, { sendNotificationEmail: false })).reason).toBe(
      'sendNotificationEmail',
    );
    const { body } = await share(ann, file, anyone);
    expect(body).toMatchObject({ id: 'anyoneWithLink', allowFileDiscovery: false });
    expect((await read()).body).toBe('the deed');
    expect((await getFile(anonymous, file, { fields: '*', key: 'k' })).body).not.toHaveProperty(
      'appProperties',
    );
    expect((await getFile(anonymous, file)).status).toBe(403);
    expect(
      (
        await send(anonymous, 'PATCH', `${DRIVE}/files/${file}`, {
          query: { key: 'k' },
          json: { name: 'x' },
        })
      ).status,
    ).toBe(401);
    await unshare(ann, file, 'anyoneWithLink');
    expect((await read()).status).toBe(404);
  });

  it('refuses roles that My Drive does not have', async () => {
    const { root, invite } = await household();
    expect((await invite(root, 'fileOrganizer')).status).toBe(400);
  });
});

describe('expiry', () => {
  it('is refused for a file of a personal account', async () => {
    const { w, file, invite } = await household();
    const reply = await invite(file, 'reader', { expirationTime: w.in(DAY) });
    expect(reply.reason).toBe('cannotSetExpiration');
    expect(w.google.outbox).toEqual([]);
  });

  it('is refused for writers of a folder, for anyone, and beyond a year', async () => {
    const { ann, w, folder, file, invite } = await household({ workspace: true });
    const at = (ms: number) => ({ expirationTime: w.in(ms) });
    expect((await invite(folder, 'writer', at(DAY))).reason).toBe('cannotSetExpiration');
    const anyone = { type: 'anyone', role: 'reader', ...at(DAY) };
    expect((await share(ann, file, anyone)).reason).toBe('cannotSetExpiration');
    expect((await invite(file, 'reader', at(400 * DAY))).status).toBe(400);
    expect((await invite(file, 'reader', at(-DAY))).status).toBe(400);
    expect((await invite(folder, 'reader', at(DAY))).status).toBe(200);
  });

  it('ends access on time and reports it in the feed of the person', async () => {
    const { bob, w, file, invite } = await household({ workspace: true });
    await invite(file, 'writer', { expirationTime: w.in(DAY) });
    w.google.grant(bob.user, [file]);
    const token = await startToken(bob);
    w.advance(DAY - 1);
    expect((await getFile(bob, file)).status).toBe(200);
    w.advance(1);
    expect((await getFile(bob, file)).status).toBe(404);
    expect((await changesSince(bob, token)).changes).toEqual([
      { changeType: 'file', removed: true, fileId: file },
    ]);
  });

  it('is cleared with removeExpiration', async () => {
    const { ann, bob, w, file, invite } = await household({ workspace: true });
    await invite(file, 'writer', { expirationTime: w.in(DAY) });
    w.google.grant(bob.user, [file]);
    const url = `${DRIVE}/files/${file}/permissions/${bob.id}`;
    const patch = (query: Record<string, boolean>, json = {}) =>
      send(ann, 'PATCH', url, { query: { ...query, fields: '*' }, json });
    expect((await patch({}, { role: 'reader' })).body.expirationTime).toBe(w.in(DAY));
    expect((await patch({ removeExpiration: true })).body).not.toHaveProperty('expirationTime');
    w.advance(2 * DAY);
    expect((await getFile(bob, file)).status).toBe(200);
  });
});

describe('change feeds', () => {
  it('names every item below a folder when access to it comes and goes', async () => {
    const { ann, bob, w, root, folder, file, invite } = await household();
    await invite(root, 'writer');
    w.google.grant(bob.user, [root, folder, file]);
    const token = await startToken(bob);
    await unshare(ann, root, bob.id);
    const lost = (await changesSince(bob, token)).changes;
    expect(lost.map((c) => c.removed)).toEqual([true, true, true]);
    expect(lost.map((c) => c.fileId)).toEqual(expect.arrayContaining([root, folder, file]));
    const next = await startToken(bob);
    await invite(root, 'reader');
    expect((await changesSince(bob, next)).changes.map((c) => c.removed)).toEqual([
      false,
      false,
      false,
    ]);
  });

  it('leaves out files the app has no grant for, and a grant makes no entry', async () => {
    const { bob, w, file, invite } = await household();
    const token = await startToken(bob);
    await invite(file, 'reader');
    expect((await changesSince(bob, token)).changes).toEqual([]);
    const next = await startToken(bob);
    w.google.grant(bob.user, [file]);
    expect((await changesSince(bob, next)).changes).toEqual([]);
  });
});

describe('search', () => {
  it('finds whole words of the content, and does not sort', async () => {
    const { ann } = await household();
    expect(await listedNames(ann, `fullText contains 'DEED'`)).toEqual(['deed']);
    expect(await listedNames(ann, `fullText contains 'dee'`)).toEqual([]);
    expect(await listedNames(ann, `fullText contains '"the deed"'`)).toEqual(['deed']);
    expect(await listedNames(ann, `fullText contains '"deed the"'`)).toEqual([]);
    const sorted = await listFiles(ann, `fullText contains 'deed'`, { orderBy: 'name' });
    expect(sorted.reason).toBe('badRequest');
  });
});

describe('the drive scope', () => {
  it('reaches everything the person can open, without a grant', async () => {
    const { ann, bob, file, invite } = await household();
    expect((await getFile(bob.all, file)).status).toBe(404);
    await invite(file, 'reader');
    expect((await getFile(bob.all, file)).status).toBe(200);
    expect(await listedNames(bob.all, `name='deed'`)).toEqual(['deed']);
    expect(await listedNames(ann.all, `name='deed'`)).toEqual(['deed']);
  });
});

describe('another app', () => {
  it('sees neither the files nor the tags of this one', async () => {
    const { ann, w, root } = await household();
    const tags = { appProperties: { k: 'v' } };
    const { id } = (await createFile(ann, { name: 'tagged', parents: [root], ...tags })).body;
    const elsewhere = { fetch: w.google.fetchFor(ann.user, ['drive.file'], 'elsewhere') };
    expect((await getFile(elsewhere, id)).status).toBe(404);
    const everything = { fetch: w.google.fetchFor(ann.user, ['drive'], 'elsewhere') };
    expect((await getFile(everything, id)).body).not.toHaveProperty('appProperties');
    const foreign = (await createFile(elsewhere, { name: 'foreign' })).body.id;
    expect((await getFile(ann, foreign)).status).toBe(404);
  });
});

describe('revisions', () => {
  it('go after 30 days or 100 newer ones, unless they are kept', async () => {
    const { ann, w, file } = await household();
    const revisions = async () => {
      const url = `${DRIVE}/files/${file}/revisions`;
      return (await send(ann, 'GET', url)).body.revisions as { id: string }[];
    };
    const [first] = await revisions();
    const url = `${DRIVE}/files/${file}/revisions/${first!.id}`;
    await send(ann, 'PATCH', url, { json: { keepForever: true } });
    for (let i = 0; i < 105; i += 1) await putText(ann, { id: file }, String(i));
    expect(await revisions()).toHaveLength(101);
    w.advance(31 * DAY);
    const left = await revisions();
    expect(left).toHaveLength(2);
    expect(left[0]).toMatchObject({ id: first!.id });
    expect(await readText(ann, file)).toBe('104');
  });

  it('count the 30 days from when newer content came', async () => {
    const { ann, w, file } = await household();
    const url = `${DRIVE}/files/${file}/revisions`;
    const count = async () => (await send(ann, 'GET', url)).body.revisions.length;
    w.advance(40 * DAY);
    await putText(ann, { id: file }, 'new');
    expect(await count()).toBe(2);
    w.advance(29 * DAY);
    expect(await count()).toBe(2);
    w.advance(2 * DAY);
    expect(await count()).toBe(1);
  });
});
