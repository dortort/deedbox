import type { FakeUser } from '@deedbox/fake-google';
import { beforeEach, describe, expect, it } from 'vitest';
import { world } from '../../../test/world.ts';
import type { World } from '../../../test/world.ts';
import type { App } from '../../app.ts';
import type { DriveItem } from '../../google/drive.ts';
import { uploadFile } from '../../google/upload.ts';
import { isCritical } from '../content.ts';
import { writeTags } from '../tags.ts';
import type { ActivityEvent, PageDoc } from '../formats.ts';
import { createVault, openVault } from '../open.ts';
import type { OpenVault, VaultRef } from '../open.ts';
import {
  copyTo,
  createFolder,
  findDuplicate,
  findDuplicateOf,
  linkFile,
  moveFile,
  renameFile,
  renameFolder,
  reorderFiles,
  setFileType,
  trashFile,
  trashFolder,
  unlinkFile,
  uploadTo,
} from './files.ts';
import type { FileDest } from './files.ts';
import { changeType, createPage, editPage, restorePage, trashPage } from './pages.ts';

const MINUTE = 60_000;
/**
 * A test that breaks an operation at each of its requests opens the household up to 120 times. The
 * one that interrupts an accept has the same limit.
 */
const SLOW = 5 * MINUTE;
const INBOX: FileDest = { to: 'inbox' };

let w: World;
let ann: FakeUser;
let bob: FakeUser;
let app: App;
let ref: VaultRef;
let v: OpenVault;
let bee: string;
let home: string;
beforeEach(async () => {
  w = world();
  ann = w.person('ann');
  bob = w.person('bob');
  app = await w.app(ann);
  ref = await createVault(app, { name: 'Home' });
  v = await openVault(app, ref);
  bee = await createPage(v, { type: 'family.person', title: 'Bee' });
  home = await createPage(v, { type: 'insurance.home', title: 'House' });
  await w.clock.advance(3 * MINUTE);
});

const saved = () => w.clock.advance(0);
const upload = (dest: FileDest, name = 'a.pdf', at = v, text = name) =>
  uploadTo(at, dest, new File([text], name, { type: 'application/pdf' }), { source: 'upload' });
const on = (pageId: string): FileDest => ({ to: 'page', pageId });
const file = (id: string, at = v) => at.model.files.value.get(id);
const entry = (pageId: string, id: string, at = v) => {
  const register = at.model.pages.value.get(pageId)?.doc.files[id];
  return register?.del ? null : register?.v;
};
const names = (path: string) => w.tree(`Home/${path}`).map((full) => full.slice(path.length + 6));
async function events(at = v): Promise<ActivityEvent[]> {
  await saved();
  return at.app.cache.events(at.id);
}
const types = async (at = v) => (await events(at)).map(({ type }) => type);

/** A full member, with the log that comes with an invitation. */
async function asBob(): Promise<OpenVault> {
  await saved();
  await app.drive.createText(
    {
      name: `${bob.permissionId}.jsonl`,
      parents: [w.file('Home/_system/activity')?.id ?? ''],
      appProperties: writeTags({ kind: 'activity', vault: ref.id }),
    },
    '',
  );
  await w.share(app, ref.id, 'writer', bob);
  const full = await openVault(await w.app(bob), { ...ref, role: 'full' });
  await saved();
  return full;
}

/** Runs an operation on a connection that dies at any one request, and then again on another. */
async function everywhere(
  prepare: () => Promise<string>,
  run: (at: OpenVault, id: string) => Promise<unknown>,
  check: (id: string, fresh: OpenVault) => void,
  moments: readonly boolean[] = [false, true],
): Promise<void> {
  for (const answered of moments) {
    let whole = false;
    for (let n = 1; !whole; n++) {
      // The clock stands still, so the outbox of one device would grow with every attempt.
      v = await w.open(ann, ref);
      const id = await prepare();
      await saved();
      const line = w.dying(n, answered);
      line.state.armed = false;
      const first = await openVault(await w.app(ann, line), ref);
      await saved();
      line.state.armed = true;
      await run(first, id).catch(() => {});
      await saved();
      whole = !line.state.dead;
      const second = await w.open(ann, ref);
      await run(second, id);
      await saved();
      check(id, await w.open(ann, ref));
    }
  }
}

describe('uploadTo', () => {
  it('the Inbox', async () => {
    const file1 = new File(['x'], 'bill.pdf', { type: 'application/pdf' });
    const id = await uploadTo(v, INBOX, file1, { source: 'gmail', msg: 'm1:2' });
    expect(file(id)).toMatchObject({ pageId: null, status: 'inbox', entry: null });
    expect(w.file('Home/Inbox/bill.pdf')?.appProperties).toEqual({
      'vf.kind': 'file',
      'vf.vault': ref.id,
      'vf.status': 'inbox',
      'vf.src': 'gmail',
      'vf.msg': 'm1:2',
    });
    expect(await events()).toMatchObject([
      { type: 'file.upload', file: id, title: 'bill.pdf', created: [id] },
    ]);
  });

  it('a page, with an entry in its record', async () => {
    const o = { source: 'scan', docType: 'family.passport', onProgress: () => {} };
    const id = await uploadTo(v, on(bee), new File(['x'], 'p.pdf'), o);
    expect(file(id)).toMatchObject({ pageId: bee, folderId: null, status: 'filed' });
    expect(entry(bee, id)).toMatchObject({
      docType: 'family.passport',
      source: 'scan',
      addedBy: ann.permissionId,
      addedAt: '2027-01-01T00:03:00.000Z',
    });
    expect(w.file('Home/Family/Bee/p.pdf')?.appProperties).toMatchObject({
      'vf.id': bee,
      'vf.cat': 'family',
      'vf.type': 'family.passport',
      'vf.status': 'filed',
    });
  });

  it('a slot again after the answer about its folder was lost', async () => {
    const slot: FileDest = { to: 'page', pageId: home, slot: 'policy' };
    let isLost = true;
    const { folderId } = v.model.pages.value.get(home) ?? {};
    const first = await openVault(
      await w.app(ann, {
        async after(r) {
          if (!isLost || r.method !== 'POST' || !r.url.includes('/drive/v3/files?')) return;
          isLost = false;
          throw new TypeError('fetch failed');
        },
      }),
      ref,
    );
    await saved();
    await expect(upload(slot, 'a.pdf', first)).rejects.toMatchObject({ kind: 'offline' });
    await upload(slot, 'a.pdf', first);
    const inside = [...w.google.files.values()].filter(({ parents }) => parents[0] === folderId);
    expect(inside.map(({ name }) => name).toSorted()).toEqual(['Policy Document', 'page.json']);
  });

  it('a slot whose folder another device has just made', async () => {
    const slot: FileDest = { to: 'page', pageId: home, slot: 'policy' };
    const other = await w.open(ann, ref);
    await upload(slot, '1.txt');
    await upload(slot, '2.txt', other);
    expect(names('Insurance/House')).toEqual([
      '',
      'Policy Document',
      'Policy Document/1.txt',
      'Policy Document/2.txt',
      'page.json',
    ]);
  });

  it('a slot, whose folder is made once', async () => {
    const slot: FileDest = { to: 'page', pageId: home, slot: 'policy' };
    const ids = await Promise.all([upload(slot, 'a.pdf'), upload(slot, 'b.pdf')]);
    await saved();
    expect(names('Insurance/House')).toEqual([
      '',
      'Policy Document',
      'Policy Document/a.pdf',
      'Policy Document/b.pdf',
      'page.json',
    ]);
    const folder = file(ids[0])?.folderId ?? '';
    expect(v.model.folders.value.get(folder)).toMatchObject({ slot: 'policy', pageId: home });
    await expect(upload({ to: 'page', pageId: home, slot: 'roof' })).rejects.toBeInstanceOf(
      RangeError,
    );
  });

  it('a slot whose folder is trashed meanwhile, or else says that it failed', async () => {
    const slot: FileDest = { to: 'page', pageId: home, slot: 'policy' };
    const nothing = async () => {};
    let trash: () => Promise<unknown> = nothing;
    const slow = await w.open(ann, ref, {
      async before(r) {
        if (r.method !== 'PUT') return;
        await trash();
        trash = nothing;
      },
    });
    const folderId = file(await upload(slot, 'a.pdf', slow), slow)?.folderId ?? '';
    await saved();
    trash = () => app.drive.update(folderId, { trashed: true });
    const id = await upload({ to: 'page', pageId: home, folderId }, 'b.pdf', slow);
    const next = file(id, slow)?.folderId ?? '';
    expect(next).not.toBe(folderId);
    expect(slow.model.folders.value.get(next)?.slot).toBe('policy');
    expect(w.google.files.get(id)?.trashed).toBe(false);
    expect(entry(home, id, slow)?.source).toBe('upload');

    const school = await createFolder(slow, bee, 'School');
    trash = () => app.drive.update(school, { trashed: true });
    const lost = upload({ to: 'page', pageId: bee, folderId: school }, 'c.pdf', slow);
    await expect(lost).rejects.toMatchObject({ kind: 'no-access' });
    const { folderId: beeFolder } = v.model.pages.value.get(bee) ?? {};
    trash = () => app.drive.update(beeFolder ?? '', { trashed: true });
    await expect(upload(on(bee), 'd.pdf', slow)).rejects.toMatchObject({ kind: 'no-access' });
  });

  it('a folder of the page, but not of another', async () => {
    const folderId = await createFolder(v, bee, 'School');
    const id = await upload({ to: 'page', pageId: bee, folderId });
    expect(file(id)).toMatchObject({ pageId: bee, folderId });
    for (const dest of [
      { to: 'page', pageId: home, folderId },
      { to: 'page', pageId: bee, folderId: 'gone' },
      { to: 'page', pageId: 'gone' },
    ] as const) {
      await expect(upload(dest)).rejects.toMatchObject({ kind: 'no-access' });
    }
  });

  it('stores the bytes as they are, under another name than the original', async () => {
    const bytes = crypto.getRandomValues(new Uint8Array(60_000));
    const scan = new File([bytes], 'scan.pdf', { type: 'application/pdf' });
    const id = await uploadTo(v, on(bee), scan, { source: 'upload', name: 'scan (2024).pdf' });
    expect(file(id)?.item).toMatchObject({ name: 'scan (2024).pdf', originalFilename: 'scan.pdf' });
    await moveFile(v, id, on(home));
    await renameFile(v, id, 'Policy.pdf');
    expect(file(id)?.item.originalFilename).toBe('scan.pdf');
    const stored = await app.drive.content(id);
    expect(new Uint8Array(await stored.arrayBuffer())).toEqual(bytes);
  });

  it('leaves one file when it is repeated under the same ID', async () => {
    const [id = ''] = await app.drive.ids(1);
    const scan = new File(['x'], 'a.pdf', { type: 'application/pdf' });
    for (let i = 0; i < 2; i++) await uploadTo(v, on(bee), scan, { source: 'upload', id });
    expect(names('Family/Bee')).toEqual(['', 'a.pdf', 'page.json']);
    expect(entry(bee, id)?.source).toBe('upload');
  });

  it('stops when it is told to', async () => {
    const signal = AbortSignal.abort();
    const run = uploadTo(v, INBOX, new File(['x'], 'a'), { source: 'upload', signal });
    await expect(run).rejects.toMatchObject({ name: 'AbortError' });
    expect(names('Inbox')).toEqual(['']);
  });
});

describe('moveFile', () => {
  it('files something from the Inbox, in one update', async () => {
    const id = await upload(INBOX);
    w.google.requests.length = 0;
    await moveFile(v, id, on(bee));
    await saved();
    const patches = w.google.requests.filter(
      ({ method, url }) => method === 'PATCH' && url.includes(id),
    );
    expect(patches).toHaveLength(1);
    expect(names('Family/Bee')).toContain('a.pdf');
    expect(w.file('Home/Family/Bee/a.pdf')?.appProperties).toMatchObject({
      'vf.status': 'filed',
      'vf.id': bee,
      'vf.src': 'upload',
    });
    expect(entry(bee, id)).toMatchObject({ source: 'upload', addedBy: ann.permissionId });
    expect((await events()).at(-1)).toMatchObject({ type: 'file.file', page: bee, file: id });
  });

  it('takes the entry to another page, and drops it on the way back to the Inbox', async () => {
    const id = await upload(on(bee));
    await editPage(v, bee, (e) => e.file(id, { summary: 'A letter', keywords: ['tax'] }));
    await moveFile(v, id, { to: 'page', pageId: home, slot: 'policy' });
    expect(entry(bee, id)).toBeNull();
    expect(entry(home, id)).toMatchObject({ summary: 'A letter', keywords: ['tax'] });
    expect(file(id)).toMatchObject({ pageId: home });
    expect(v.model.folders.value.get(file(id)?.folderId ?? '')?.slot).toBe('policy');
    await moveFile(v, id, INBOX);
    expect(entry(home, id)).toBeNull();
    expect(file(id)).toMatchObject({ pageId: null, status: 'inbox' });
    await saved();
    const tags = w.file('Home/Inbox/a.pdf')?.appProperties;
    expect(tags).toMatchObject({ 'vf.status': 'inbox' });
    expect(tags).not.toHaveProperty('vf.id');
    expect(tags).not.toHaveProperty('vf.cat');
    const moves = (await events()).filter(({ type }) => type === 'file.move');
    expect(moves.map(({ page }) => page)).toEqual([home, home]);
  });

  it('takes the entries of several files that move at once', async () => {
    const ids: string[] = [];
    for (let n = 0; n < 6; n++) ids.push(await upload(on(bee), `${n}.pdf`));
    await editPage(v, bee, (e) => {
      for (const id of ids)
        e.file(id, { docType: 'insurance.claim', summary: id, keywords: ['k'] });
    });
    await saved();
    await Promise.all(ids.map((id) => moveFile(v, id, on(home))));
    await w.clock.advance(2 * MINUTE);
    const { files } = w.json<PageDoc>('Home/Insurance/House/page.json');
    for (const id of ids) {
      const known = { docType: 'insurance.claim', summary: id, keywords: ['k'] };
      expect(files[id]?.v).toMatchObject({ ...known, addedBy: ann.permissionId });
    }
  });

  it('an entry somebody else has made up for the file loses against the one it had', async () => {
    const id = await upload(on(bee));
    await editPage(v, bee, (e) => e.file(id, { summary: 'A letter' }));
    await w.clock.advance(2 * MINUTE);
    const other = await asBob();
    let seen = false;
    const slow = await w.open(ann, ref, {
      // Bob sees the file on the new page before its entry is there.
      async after(r) {
        if (seen || r.method !== 'PATCH' || !r.url.includes(id)) return;
        seen = true;
        await other.feed.poll();
      },
    });
    await moveFile(slow, id, on(home));
    await w.clock.advance(1000);
    await editPage(other, home, (e) => e.notes('Written later'));
    await w.clock.advance(5 * MINUTE);
    expect(seen).toBe(true);
    const { files, notes } = w.json<PageDoc>('Home/Insurance/House/page.json');
    expect(notes.v).toBe('Written later');
    expect(files[id]?.v?.summary).toBe('A letter');
  });

  it('to where it is does nothing', async () => {
    const id = await upload(on(bee));
    await saved();
    const before = await events();
    await moveFile(v, id, on(bee));
    expect(await events()).toEqual(before);
    expect(entry(bee, id)?.source).toBe('upload');
  });

  it(
    'can be repeated when it died at any one request',
    async () => {
      let n = 0;
      await everywhere(
        async () => {
          const id = await upload(on(bee), `move-${(n += 1)}.pdf`);
          await editPage(v, bee, (e) => e.file(id, { summary: `Summary ${n}` }));
          return id;
        },
        (at, id) => moveFile(at, id, on(home)),
        (id, fresh) => {
          expect(file(id, fresh)).toMatchObject({ pageId: home, status: 'filed' });
          expect(entry(home, id, fresh)?.summary).toBe(`Summary ${n}`);
          expect(entry(bee, id, fresh)).toBeNull();
        },
      );
    },
    SLOW,
  );

  it('two people who move it at once leave it in one place', async () => {
    const id = await upload(on(bee));
    await saved();
    const third = await createPage(v, { type: 'family.pet', title: 'Rex' });
    await saved();
    const other = await asBob();
    await Promise.all([moveFile(v, id, on(home)), moveFile(other, id, on(third))]);
    await w.clock.advance(2 * MINUTE);
    expect(w.google.files.get(id)?.parents).toHaveLength(1);
    await v.feed.poll();
    const at = file(id)?.pageId ?? '';
    expect([home, third]).toContain(at);
    expect(entry(at, id)).not.toBeNull();
  });

  it('a viewer may not', async () => {
    const id = await upload(on(bee));
    await saved();
    await w.share(app, ref.id, 'reader', bob);
    const viewer = await openVault(await w.app(bob), { ...ref, role: 'partial' });
    for (const run of [
      moveFile(viewer, id, INBOX),
      renameFile(viewer, id, 'b.pdf'),
      trashFile(viewer, id),
      linkFile(viewer, id, home),
      createFolder(viewer, bee, 'X'),
      upload(on(bee), 'c.pdf', viewer),
    ]) {
      await expect(run).rejects.toMatchObject({ kind: 'no-access' });
    }
  });
});

describe('the type of a document', () => {
  const typeOf = (id: string, at = v) => at.model.item(id)?.appProperties?.['vf.type'];

  it('is that of the slot it is put into, unless it has one', async () => {
    const slot: FileDest = { to: 'page', pageId: home, slot: 'policy' };
    const id = await upload(slot);
    const folderId = file(id)?.folderId ?? '';
    const moved = await upload(INBOX, 'b.pdf');
    await moveFile(v, moved, { to: 'page', pageId: home, folderId });
    for (const one of [id, moved]) {
      expect(typeOf(one)).toBe('insurance.policy');
      expect(entry(home, one)?.docType).toBe('insurance.policy');
      expect(isCritical(v, one)).toBe(true);
    }
    const known = { source: 'upload', docType: 'insurance.declarations' };
    const other = await uploadTo(v, slot, new File(['c'], 'c.pdf'), known);
    expect(entry(home, other)?.docType).toBe('insurance.declarations');
  });

  it('is set and taken back on every record that shows the file', async () => {
    const id = await upload(on(bee));
    await linkFile(v, id, home);
    expect(isCritical(v, id)).toBe(false);
    await setFileType(v, id, 'family.passport');
    expect(typeOf(id)).toBe('family.passport');
    expect([entry(bee, id)?.docType, entry(home, id)?.docType]).toEqual([
      'family.passport',
      'family.passport',
    ]);
    expect(entry(home, id)?.linkedFrom).toBe(bee);
    expect(isCritical(v, id)).toBe(true);
    await setFileType(v, id, null);
    expect(typeOf(id)).toBeUndefined();
    expect(entry(bee, id)?.docType).toBeNull();
  });

  it('is kept on a file in the Inbox, and goes along when it is filed', async () => {
    const id = await upload(INBOX);
    await setFileType(v, id, 'family.passport');
    expect(isCritical(v, id)).toBe(true);
    await moveFile(v, id, on(bee));
    expect(entry(bee, id)?.docType).toBe('family.passport');
  });

  it('is set also where the file has no entry yet', async () => {
    const id = await upload(on(bee));
    await v.docs.edit({ fileId: v.model.pages.value.get(bee)?.recordId ?? '' }, (e) =>
      e.del(['files', id]),
    );
    await setFileType(v, id, 'family.passport');
    expect(entry(bee, id)).toMatchObject({ docType: 'family.passport', source: 'upload' });
  });

  it('is not changed by somebody who may only read', async () => {
    const id = await upload(on(bee));
    await w.share(app, ref.id, 'reader', bob);
    const reader = await openVault(await w.app(bob), { ...ref, role: 'full' });
    await expect(setFileType(reader, id, 'family.passport')).rejects.toMatchObject({
      kind: 'no-access',
    });
  });
});

describe('linkFile', () => {
  const shortcuts = () =>
    [...w.google.files.values()].filter(
      ({ mimeType, trashed }) => mimeType === 'application/vnd.google-apps.shortcut' && !trashed,
    );

  it('shows a file on a second page, through a shortcut', async () => {
    const id = await upload(on(bee));
    await editPage(v, bee, (e) => e.file(id, { summary: 'Policy of both' }));
    await Promise.all([linkFile(v, id, home), linkFile(v, id, home)]);
    await linkFile(v, id, bee);
    await saved();
    const [shortcut] = shortcuts();
    expect(shortcuts()).toHaveLength(1);
    expect(v.model.item(shortcut?.id ?? '')?.shortcutDetails?.targetId).toBe(id);
    expect(entry(home, id)).toMatchObject({
      summary: 'Policy of both',
      linkedFrom: bee,
      shortcutId: shortcut?.id,
    });
    expect(v.model.files.value.size).toBe(1);
    expect((await types()).filter((type) => type === 'file.file')).toHaveLength(1);
    await expect(linkFile(v, await upload(INBOX, 'b.pdf'), home)).rejects.toBeInstanceOf(
      RangeError,
    );
  });

  it(
    'can be repeated when it died at any one request',
    async () => {
      let n = 0;
      await everywhere(
        () => upload(on(bee), `link-${(n += 1)}.pdf`),
        (at, id) => linkFile(at, id, home),
        (id, fresh) => {
          const mine = shortcuts().filter(({ name }) => name === file(id, fresh)?.item.name);
          expect(mine).toHaveLength(1);
          expect(entry(home, id, fresh)).toMatchObject({
            linkedFrom: bee,
            shortcutId: mine[0]?.id,
          });
        },
      );
    },
    SLOW,
  );

  it('follows a file that moves, is renamed, or comes to the page itself', async () => {
    const third = await createPage(v, { type: 'family.pet', title: 'Rex' });
    const id = await upload(on(bee));
    await linkFile(v, id, home);
    await renameFile(v, id, 'policy.pdf');
    expect(shortcuts()[0]?.name).toBe('policy.pdf');
    await moveFile(v, id, on(third));
    expect(entry(home, id)?.linkedFrom).toBe(third);
    await moveFile(v, id, on(home));
    expect(entry(home, id)).not.toHaveProperty('linkedFrom');
    expect(entry(home, id)).not.toHaveProperty('shortcutId');
    expect(shortcuts()).toEqual([]);
  });

  it('can be taken back, which leaves the file where it is filed', async () => {
    const id = await upload(on(bee));
    await linkFile(v, id, home);
    await unlinkFile(v, id, home);
    expect(shortcuts()).toEqual([]);
    expect(entry(home, id)).toBeNull();
    expect(entry(bee, id)).not.toBeNull();
    expect(w.google.files.get(id)?.trashed).toBe(false);
    await unlinkFile(v, id, bee);
    expect(entry(bee, id)).not.toBeNull();
    expect((await events()).at(-1)).toMatchObject({ type: 'page.update', page: home });
  });

  it('ends when the file goes back to the Inbox or into the trash', async () => {
    const [a, b] = [await upload(on(bee), 'a.pdf'), await upload(on(bee), 'b.pdf')];
    await linkFile(v, a, home);
    await linkFile(v, b, home);
    await moveFile(v, a, INBOX);
    expect(shortcuts()).toHaveLength(1);
    await trashFile(v, b);
    expect(shortcuts()).toEqual([]);
    expect([entry(home, a), entry(home, b)]).toEqual([null, null]);
  });
});

describe('renameFile', () => {
  it('renames in Drive and refuses an empty name', async () => {
    const id = await upload(on(bee));
    await renameFile(v, id, ' policy.pdf ');
    await renameFile(v, id, 'policy.pdf');
    expect(file(id)?.item.name).toBe('policy.pdf');
    expect((await types()).filter((type) => type === 'file.rename')).toHaveLength(1);
    await expect(renameFile(v, id, ' ')).rejects.toBeInstanceOf(RangeError);
    await expect(renameFile(v, 'gone', 'x')).rejects.toMatchObject({ kind: 'no-access' });
  });
});

describe('trashFile', () => {
  it('trashes a file of one own, and its entry', async () => {
    const id = await upload(on(bee));
    await trashFile(v, id);
    expect([file(id), entry(bee, id)]).toEqual([undefined, null]);
    expect(w.google.files.get(id)?.trashed).toBe(true);
    expect((await events()).at(-1)).toMatchObject({
      type: 'file.trash',
      title: 'a.pdf',
      page: bee,
    });
    await trashFile(v, id);
    expect((await types()).filter((type) => type === 'file.trash')).toHaveLength(1);
  });

  it(
    'can be repeated when it died at any one request',
    async () => {
      let n = 0;
      await everywhere(
        () => upload(on(bee), `trash-${(n += 1)}.pdf`),
        (at, id) => trashFile(at, id),
        (id, fresh) => {
          expect(w.google.files.get(id)?.trashed).toBe(true);
          expect([file(id, fresh), entry(bee, id, fresh)]).toEqual([undefined, null]);
        },
      );
    },
    SLOW,
  );

  it('marks a file of somebody else, in a page and in the Inbox', async () => {
    const [filed, waiting] = [await upload(on(bee)), await upload(INBOX)];
    const full = await asBob();
    expect(full.role).toBe('full');
    await trashFile(full, filed);
    await trashFile(full, waiting);
    await saved();
    expect([file(filed, full), file(waiting, full)]).toEqual([undefined, undefined]);
    expect(w.google.files.get(filed)?.trashed).toBe(false);
    expect(w.google.files.get(waiting)?.appProperties['vf.status']).toBe('removed');
    await v.feed.poll();
    expect([file(filed), file(waiting)]).toEqual([undefined, undefined]);
    expect(v.model.pages.value.get(bee)?.doc.removed[filed]?.v).toBe(true);
    expect(await types(full)).toEqual(['file.trash', 'file.trash']);
  });
});

describe('folders', () => {
  it('are made once for one ID, with their account', async () => {
    const [id = ''] = await app.drive.ids(1);
    const o = { id, accountId: 'acc' };
    expect(await createFolder(v, bee, 'Bank', o)).toBe(id);
    expect(await createFolder(v, bee, 'Bank', o)).toBe(id);
    const other = await w.open(ann, ref);
    await createFolder(other, bee, 'Bank', o);
    await saved();
    expect(names('Family/Bee')).toEqual(['', 'Bank', 'page.json']);
    expect(v.model.folders.value.get(id)).toMatchObject({ name: 'Bank', accountId: 'acc' });
    expect((await types()).filter((type) => type === 'folder.create')).toHaveLength(1);
    expect(await types(other)).toEqual([]);
  });

  it('are renamed and trashed, with what is in them', async () => {
    const folderId = await createFolder(v, bee, 'School', { accountId: 'x' });
    const id = await upload({ to: 'page', pageId: bee, folderId });
    await linkFile(v, id, home);
    await renameFolder(v, folderId, 'University');
    await renameFolder(v, folderId, 'University');
    expect(w.file('Home/Family/Bee/University')?.id).toBe(folderId);
    await trashFolder(v, folderId);
    expect([file(id), entry(bee, id), entry(home, id)]).toEqual([undefined, null, null]);
    expect(v.model.folders.value.size).toBe(0);
    expect(names('Family/Bee')).toEqual(['', 'page.json']);
    expect((await events()).slice(-2)).toMatchObject([
      { type: 'page.update', data: { keys: ['folders'] } },
      { type: 'page.update', data: { keys: ['folders'] } },
    ]);
    await expect(renameFolder(v, folderId, 'X')).rejects.toMatchObject({ kind: 'no-access' });
  });

  it('of somebody else are marked', async () => {
    const folderId = await createFolder(v, bee, 'School');
    const id = await upload({ to: 'page', pageId: bee, folderId });
    const full = await asBob();
    await trashFolder(full, folderId);
    await saved();
    await v.feed.poll();
    expect([v.model.folders.value.size, file(id)]).toEqual([0, undefined]);
    expect(w.google.files.get(folderId)?.trashed).toBe(false);
  });

  it('and files keep the order they are given', async () => {
    const folderId = await createFolder(v, bee, 'School');
    const id = await upload(on(bee));
    await reorderFiles(v, bee, [id, folderId]);
    await saved();
    const { order } = w.json<PageDoc>('Home/Family/Bee/page.json');
    expect(order).toMatchObject({ [id]: { v: 0 }, [folderId]: { v: 1 } });
    expect(v.model.folders.value.get(folderId)?.order).toBe(1);
  });
});

// By themselves, because the household grows with every round.
describe.each([
  ['before Google had acted', [false]],
  ['before the answer came', [true]],
])('when it died at any one request, %s, it can be repeated:', (_, moments) => {
  let n = 0;
  const pet = () => createPage(v, { type: 'family.pet', title: `Rex ${(n += 1)}` });
  const inside = (path: string) => names(path).toSorted();

  it('createFolder', { timeout: SLOW }, () =>
    everywhere(
      async () => (await app.drive.ids(1))[0] ?? '',
      (at, id) => createFolder(at, bee, `Bank ${id}`, { id, accountId: 'x' }),
      (id, fresh) => {
        expect(fresh.model.folders.value.get(id)).toMatchObject({ pageId: bee, accountId: 'x' });
        expect(inside(`Family/Bee/Bank ${id}`)).toEqual(['']);
      },
      moments,
    ),
  );

  it.each([
    ['a connection', { auto: false }],
    ['the end of a connection', null],
  ])('editPage with %s', { timeout: SLOW }, (__, connection) =>
    everywhere(
      async () => {
        const id = await pet();
        await editPage(v, id, (e) => e.connection(bee, { auto: true }));
        return id;
      },
      (at, id) => editPage(at, id, (e) => e.connection(bee, connection)),
      (id, fresh) => {
        const register = fresh.model.pages.value.get(id)?.doc.connections[bee];
        expect([register?.v, register?.del ?? false]).toEqual([connection, connection === null]);
      },
      moments,
    ),
  );

  it('changeType', { timeout: SLOW }, () =>
    everywhere(
      async () => {
        const id = await pet();
        await upload(on(id));
        return id;
      },
      (at, id) => changeType(at, id, 'contacts.person'),
      (id, fresh) => {
        const title = fresh.model.pages.value.get(id)?.title ?? '';
        expect(fresh.model.pages.value.get(id)?.category).toBe('contacts');
        expect(inside(`Family/${title}`)).toEqual([]);
        expect(inside(`Contacts/${title}`)).toEqual(['', 'a.pdf', 'page.json']);
        for (const path of inside(`Contacts/${title}`)) {
          const tagged = w.file(`Home/Contacts/${title}${path && `/${path}`}`);
          expect(tagged?.appProperties['vf.cat']).toBe('contacts');
        }
      },
      moments,
    ),
  );

  it('trashPage', { timeout: SLOW }, () =>
    everywhere(
      pet,
      (at, id) => trashPage(at, id),
      (id, fresh) => {
        expect(fresh.model.pages.value.has(id)).toBe(false);
        expect(inside(`Family/Rex ${n}`)).toEqual([]);
      },
      moments,
    ),
  );

  it('restorePage', { timeout: SLOW }, () =>
    everywhere(
      async () => {
        const id = await pet();
        await saved();
        await trashPage(v, id);
        return id;
      },
      (at, id) => restorePage(at, id),
      (id, fresh) => {
        expect(fresh.model.pages.value.get(id)?.title).toBe(`Rex ${n}`);
        expect(inside(`Family/Rex ${n}`)).toEqual(['', 'page.json']);
      },
      moments,
    ),
  );

  it('renameFile', { timeout: SLOW }, () =>
    everywhere(
      async () => {
        const id = await upload(on(bee));
        await linkFile(v, id, home);
        return id;
      },
      (at, id) => renameFile(at, id, `new ${id}.pdf`),
      (id, fresh) => {
        const shortcut = fresh.model
          .items('shortcut')
          .find(({ shortcutDetails }) => shortcutDetails?.targetId === id);
        expect([file(id, fresh)?.item.name, shortcut?.name]).toEqual([
          `new ${id}.pdf`,
          `new ${id}.pdf`,
        ]);
      },
      moments,
    ),
  );

  it('trashFolder', { timeout: SLOW }, () => {
    let filed = '';
    return everywhere(
      async () => {
        const id = await createFolder(v, bee, `School ${(n += 1)}`, { accountId: 'x' });
        filed = await upload({ to: 'page', pageId: bee, folderId: id });
        await linkFile(v, filed, home);
        return id;
      },
      (at, id) => trashFolder(at, id),
      (id, fresh) => {
        expect(w.google.files.get(id)?.trashed).toBe(true);
        expect(fresh.model.folders.value.has(id)).toBe(false);
        expect(fresh.model.pages.value.get(bee)?.doc.folders[id]).toMatchObject({ del: true });
        expect([entry(bee, filed, fresh), entry(home, filed, fresh)]).toEqual([null, null]);
      },
      moments,
    );
  });
});

describe('duplicates', () => {
  it('are found before an upload by content, a filed one first', async () => {
    const waiting = await upload(INBOX, 'a.pdf', v, 'same');
    const copy = new File(['same'], 'other name.pdf');
    expect((await findDuplicate(v, copy))?.id).toBe(waiting);
    const filed = await upload(on(bee), 'b.pdf', v, 'same');
    expect((await findDuplicate(v, copy))?.id).toBe(filed);
    expect(await findDuplicate(v, new File(['else'], 'a.pdf'))).toBeNull();
    const large = { size: 50 * 1024 ** 2 + 1 } as File;
    expect(await findDuplicate(v, large)).toBeNull();
  });

  it('are found in Drive among filed files, by SHA-256 or else MD5', async () => {
    const waiting = await upload(INBOX, 'a.pdf', v, 'same');
    await upload(INBOX, 'b.pdf', v, 'same');
    expect(findDuplicateOf(v, waiting)).toBeNull();
    const filed = await upload(on(bee), 'c.pdf', v, 'same');
    await upload(on(bee), 'd.pdf', v, 'else');
    expect(findDuplicateOf(v, waiting)?.id).toBe(filed);
    expect(findDuplicateOf(v, filed)).toBeNull();
    expect(findDuplicateOf(v, 'gone')).toBeNull();
    const item = file(filed)?.item;
    delete item?.sha256Checksum;
    expect(findDuplicateOf(v, waiting)?.id).toBe(filed);
  });
});

describe('copying a file of the own Drive', () => {
  async function original(size = 3): Promise<DriveItem> {
    // Made by another household in the same Drive, whose tags mean nothing here.
    const appProperties = writeTags({
      kind: 'file',
      vault: 'other',
      id: 'other-page',
      type: 'legal.will',
      msg: 'mail:1',
      slot: 'policy',
    });
    const create = { name: 'Scan.pdf', parents: ['root'], appProperties };
    const pdf = new File([new Uint8Array(size)], 'Scan.pdf', { type: 'application/pdf' });
    return uploadFile(app.upload, create, pdf, {});
  }
  const copies = () => [...w.google.files.values()].filter(({ name }) => name === 'Scan.pdf');

  it('leaves the original alone and does not take over its tags', async () => {
    const source = await original();
    const before = structuredClone(w.google.files.get(source.id));
    const id = await copyTo(v, INBOX, source, { source: 'drive' });
    expect(file(id)?.status).toBe('inbox');
    expect(file(id)?.item.appProperties).toEqual(
      writeTags({ kind: 'file', vault: v.id, status: 'inbox', src: 'drive', from: source.id }),
    );
    expect(names('Inbox')).toContain('Scan.pdf');
    expect(w.google.files.get(source.id)).toEqual(before);
    expect(await types()).toContain('file.upload');
  });

  it('files the copy with a record and keeps where it came from', async () => {
    const source = await original();
    const dest: FileDest = { to: 'page', pageId: home, slot: 'policy' };
    const id = await copyTo(v, dest, source, { source: 'drive' });
    expect(entry(home, id)).toMatchObject({ source: 'drive', docType: 'insurance.policy' });
    await moveFile(v, id, on(bee));
    expect(file(id)?.item.appProperties).toMatchObject({ 'vf.from': source.id, 'vf.id': bee });
  });

  it('makes one copy when it is repeated after a lost answer', { timeout: SLOW }, async () => {
    const source = await original();
    const [id = ''] = await app.drive.ids(1);
    let isLost = true;
    const lossy = await w.app(ann, {
      after(r) {
        if (!isLost || !r.url.includes('/copy')) return;
        isLost = false;
        throw new TypeError('fetch failed');
      },
    });
    const at = await openVault(lossy, ref);
    const again = () => copyTo(at, INBOX, source, { source: 'drive', id });
    await expect(again()).rejects.toMatchObject({ kind: 'offline' });
    expect(await again()).toBe(id);
    expect(copies()).toHaveLength(2);
  });

  it('lets Google copy a large file, without a byte of it passing through here', async () => {
    const source = await original(6_000_000);
    const from = w.google.requests.length;
    const id = await copyTo(v, INBOX, source, { source: 'drive' });
    expect(file(id)?.item.size).toBe('6000000');
    const made = w.google.requests.slice(from).map(({ url }) => url);
    expect(made.filter((url) => /upload|alt=media/.test(url))).toEqual([]);
  });
});
