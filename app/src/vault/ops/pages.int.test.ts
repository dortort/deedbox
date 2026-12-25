import type { FakeUser } from '@deedbox/fake-google';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { testFieldLock } from '../../../test/fieldLock.ts';
import { world } from '../../../test/world.ts';
import type { World } from '../../../test/world.ts';
import type { App } from '../../app.ts';
import { LockedFields } from '../../core/errors.ts';
import { fieldLock, readAccountNumber, readField } from '../fieldLock.ts';
import type { ActivityEvent, PageDoc, Reminder, VaultDoc } from '../formats.ts';
import type { Page } from '../model.ts';
import { createVault, openVault } from '../open.ts';
import type { OpenVault, VaultRef } from '../open.ts';
import { writeTags } from '../tags.ts';
import {
  archivePage,
  changeType,
  createPage,
  editPage,
  reorderPages,
  restorePage,
  trashPage,
} from './pages.ts';
import { uploadTo } from './files.ts';

const MINUTE = 60_000;

let w: World;
let ann: FakeUser;
let bob: FakeUser;
let app: App;
let ref: VaultRef;
let v: OpenVault;
beforeEach(async () => {
  w = world();
  ann = w.person('ann');
  bob = w.person('bob');
  app = await w.app(ann);
  ref = await createVault(app, { name: 'Home' });
  v = await openVault(app, ref);
  await w.clock.advance(2 * MINUTE);
});
afterEach(() => {
  fieldLock.value = null;
});

const saved = () => w.clock.advance(0);
const record = (path: string) => w.json<PageDoc>(`Home/${path}/page.json`);
const page = (id: string, at = v) => at.model.pages.value.get(id);
const inside = (path: string) => w.tree(`Home/${path}`).map((full) => full.slice(5));
async function events(at = v): Promise<ActivityEvent[]> {
  await saved();
  return at.app.cache.events(at.id);
}
const types = async (at = v) => (await events(at)).map(({ type }) => type);

/** Bob as a member who may edit everything, or only one folder. */
async function member(
  role: 'full' | 'partial',
  folderId = ref.id,
  locked = false,
): Promise<OpenVault> {
  await saved();
  if (role === 'partial') {
    const manifest = {
      schema: 1,
      kind: 'manifest',
      vaultId: ref.id,
      memberId: bob.permissionId,
      locked: { v: locked, t: '2027', by: ann.permissionId },
      items: Object.fromEntries(
        [...w.google.files.values()]
          .filter(({ appProperties }) => appProperties['vf.kind'] === 'category')
          .map(({ id }) => [id, { v: { kind: 'category', pageId: null }, t: '2027', by: 'ann' }]),
      ),
    };
    const { id } = await app.drive.createText(
      {
        name: `${bob.permissionId}.json`,
        parents: [w.file('Home/_system/access')?.id ?? ''],
        mimeType: 'application/json',
        appProperties: writeTags({ kind: 'manifest', vault: ref.id }),
      },
      JSON.stringify(manifest),
    );
    await w.share(app, id, 'writer', bob);
  }
  await w.share(app, folderId, 'writer', bob);
  return openVault(await w.app(bob), { ...ref, role });
}

describe('createPage', () => {
  it('makes a folder and a record, and logs both', async () => {
    const fields = { species: 'dog', microchipNumber: ' 985 ', breed: '' };
    const id = await createPage(v, { type: 'family.pet', title: ' Rex ', fields });
    // On screen before Drive has the record.
    expect(page(id)).toMatchObject({ title: 'Rex', category: 'family' });
    await saved();
    expect(inside('Family')).toEqual(['Family', 'Family/Rex', 'Family/Rex/page.json']);
    expect(record('Family/Rex')).toEqual({
      schema: 1,
      kind: 'page',
      id,
      createdAt: '2027-01-01T00:02:00.000Z',
      type: expect.objectContaining({ v: 'family.pet', by: ann.permissionId }),
      title: expect.objectContaining({ v: 'Rex' }),
      fields: {
        species: expect.objectContaining({ v: 'dog' }),
        microchipNumber: expect.objectContaining({ v: '985' }),
      },
    });
    const [folder, file] = [w.file('Home/Family/Rex'), w.file('Home/Family/Rex/page.json')];
    expect(folder?.appProperties).toEqual({
      'vf.kind': 'page',
      'vf.vault': ref.id,
      'vf.id': id,
      'vf.cat': 'family',
    });
    expect(file?.appProperties).toMatchObject({ 'vf.kind': 'record', 'vf.type': 'family.pet' });
    expect(await events()).toMatchObject([
      { type: 'page.create', page: id, title: 'Rex', created: [folder?.id, file?.id] },
    ]);
  });

  it('refuses unknown types, empty titles and values that do not fit', async () => {
    const attempts = [
      { type: 'family.dragon', title: 'Smaug' },
      { type: 'garden.tree', title: 'Oak' },
      { type: 'family.pet', title: ' ' },
    ];
    for (const attempt of attempts) {
      await expect(createPage(v, attempt)).rejects.toBeInstanceOf(RangeError);
    }
    expect(inside('Family')).toEqual(['Family']);
    const id = await createPage(v, {
      type: 'family.pet',
      title: 'Rex',
      fields: { species: 'dog' },
    });
    const edit = editPage(v, id, (e) => e.field('birthDate', 'last spring'));
    await expect(edit).rejects.toBeInstanceOf(RangeError);
  });

  it('with the same IDs makes one page, on any device, and keeps later edits', async () => {
    const [folder = '', item = ''] = await app.drive.ids(2);
    const byId = { type: 'family.pet', title: 'Rex', id: 'page-1' };
    const input = { ...byId, itemIds: { folder, record: item } };
    await Promise.all([createPage(v, input), createPage(v, input)]);
    await editPage(v, 'page-1', (e) => e.title('Rexy'));
    await saved();
    const other = await w.open(ann, ref);
    await createPage(other, input);
    // The page is known by its ID alone, too.
    await createPage(await w.open(ann, ref), byId);
    await w.clock.advance(2 * MINUTE);
    expect(inside('Family')).toEqual(['Family', 'Family/Rexy', 'Family/Rexy/page.json']);
    expect(record('Family/Rexy').title.v).toBe('Rexy');
    expect(w.file('Home/Family/Rexy')?.id).toBe(folder);
    expect(await types(other)).toEqual([]);
  });

  it('with the same ID in a second tab waits for the record of the first', async () => {
    let isOnline = true;
    const o = {
      name: 'same-id',
      locks: app.locks,
      async before(r: Request) {
        if (!r.url.includes('/upload/')) return;
        await w.clock.sleep(5000);
        if (!isOnline) throw new TypeError('fetch failed');
      },
    };
    const tabs = [await w.app(ann, o), await w.app(ann, o)];
    const [one, two] = await Promise.all(tabs.map((tab) => openVault(tab, ref)));
    if (!one || !two) throw new Error('two tabs were opened');
    await w.clock.advance(2 * MINUTE);
    const input = { type: 'family.pet', title: 'Rex', id: 'same' };
    const make = () => Promise.all([createPage(one, input), createPage(two, input)]);
    isOnline = false;
    const offline = make().catch((error: unknown) => error);
    await w.clock.advance(20_000);
    expect(await offline).toMatchObject({ kind: 'offline' });
    isOnline = true;
    const made = make();
    await w.clock.advance(3 * MINUTE);
    await made;
    expect(page('same', two)?.title).toBe('Rex');
    expect(inside('Family')).toEqual(['Family', 'Family/Rex', 'Family/Rex/page.json']);
    expect(record('Family/Rex').title.v).toBe('Rex');
  });

  it.each([
    ['before', false],
    ['after', true],
  ])('can be repeated when it died %s any one request', async (_, answered) => {
    let whole = false;
    for (let n = 1; !whole; n++) {
      const [folder = '', item = ''] = await app.drive.ids(2);
      const title = `Rex ${n}`;
      const itemIds = { folder, record: item };
      const input = { type: 'family.pet', title, id: `page-${n}`, itemIds };
      const line = w.dying(n, answered);
      line.state.armed = false;
      const first = await openVault(await w.app(ann, line), ref);
      await saved();
      line.state.armed = true;
      await createPage(first, input).catch(() => {});
      await saved();
      whole = !line.state.dead;
      await createPage(v, input);
      await saved();
      const path = `Family/${title}`;
      expect(inside(path)).toEqual([path, `${path}/page.json`]);
      expect(record(path).title.v).toBe(title);
    }
  });

  it('a partial member can add a page only where they may add one', async () => {
    const family = w.file('Home/Family')?.id ?? '';
    const partial = await member('partial', family);
    expect(partial.role).toBe('partial');
    await createPage(partial, { type: 'family.pet', title: 'Bobs dog' });
    await saved();
    expect(inside('Family/Bobs dog')).toHaveLength(2);
    await expect(
      createPage(partial, { type: 'contacts.person', title: 'X' }),
    ).rejects.toMatchObject({ kind: 'no-access' });
    expect(await events(partial)).toEqual([]);
  });
});

describe('editPage', () => {
  let rex: string;
  beforeEach(async () => {
    rex = await createPage(v, { type: 'family.pet', title: 'Rex', fields: { species: 'dog' } });
    await w.clock.advance(MINUTE + 15_000);
    await w.clock.advance(MINUTE);
  });
  const reminder: Reminder = {
    title: 'Vaccination',
    due: '2027-05-01',
    notify: ['P7D'],
    repeat: 'YEARLY',
    notes: '',
    auto: null,
  };

  it('writes one patch, renames the folder and logs what changed', async () => {
    w.google.requests.length = 0;
    await editPage(v, rex, (e) => {
      e.title('Rexy');
      e.notes('Bites.');
      e.field('breed', ' Beagle ', { src: 'file-1' });
      e.field('species', null);
      e.reminder('r1', reminder);
      e.connection('page-2', { auto: false, label: 'Owner' });
    });
    await saved();
    const doc = record('Family/Rexy');
    expect(doc.notes.v).toBe('Bites.');
    expect(doc.fields['breed']).toMatchObject({ v: 'Beagle', src: 'file-1' });
    expect(doc.fields['species']).toMatchObject({ v: null, del: true });
    expect(doc.reminders['r1']?.v).toEqual(reminder);
    expect(doc.connections['page-2']?.v).toEqual({ auto: false, label: 'Owner' });
    const uploads = w.google.requests.filter(({ url }) => url.includes('/upload/'));
    expect(uploads).toHaveLength(1);
    expect(await events()).toMatchObject([
      { type: 'reminder.create', data: { id: 'r1' } },
      { type: 'connection.add', data: { id: 'page-2' } },
      { type: 'page.update', title: 'Rexy', data: { keys: expect.any(Array) } },
    ]);
    const keys = (await events()).at(-1)?.data?.['keys'] as string[];
    expect(keys.toSorted((a, b) => a.localeCompare(b))).toEqual([
      'breed',
      'notes',
      'species',
      'title',
    ]);
  });

  it('that changes nothing writes and logs nothing', async () => {
    w.google.requests.length = 0;
    await editPage(v, rex, (e) => {
      e.title('Rex');
      e.field('species', 'dog');
      e.field('breed', null);
      e.reminder('none', null);
      e.file('none', null);
    });
    await saved();
    expect(w.google.requests).toEqual([]);
    expect(await events()).toEqual([]);
  });

  it('logs a reminder that is done or removed, but not one that is muted', async () => {
    await editPage(v, rex, (e) => e.reminder('r1', reminder));
    await editPage(v, rex, (e) => e.reminderState('r1', { muted: true }));
    await editPage(v, rex, (e) => e.reminderState('r1', { doneThrough: '2027-05-01' }));
    expect(page(rex)?.doc.reminderState['r1']?.v).toEqual({
      doneThrough: '2027-05-01',
      muted: true,
    });
    await editPage(v, rex, (e) => e.reminder('r1', null));
    expect(page(rex)?.doc.reminderState['r1']?.del).toBe(true);
    expect(await types()).toEqual(['reminder.create', 'reminder.done', 'reminder.remove']);
  });

  it('does not log a reminder as done when that is undone', async () => {
    await editPage(v, rex, (e) => e.reminder('r1', reminder));
    for (const doneThrough of ['2027-05-01', '2028-05-01', '2027-05-01', null]) {
      await editPage(v, rex, (e) => e.reminderState('r1', { doneThrough }));
    }
    expect(await types()).toEqual(['reminder.create', 'reminder.done', 'reminder.done']);
  });

  it('a reminder that follows a date bears its time, so what a person changed since wins', async () => {
    const auto = { ...reminder, auto: 'pet-vaccination' };
    const id = 'auto:pet-vaccination';
    await editPage(v, rex, (e) => e.field('vaccinationDue', '2027-05-01'));
    const from = page(rex)?.doc.fields['vaccinationDue'];
    if (!from) throw new Error('the date was set');
    await saved();
    const other = await w.open(ann, ref);
    await editPage(v, rex, (e) => e.reminder(id, auto, { from }));
    expect(page(rex)?.doc.reminders[id]).toEqual({ v: auto, t: from.t, by: from.by });
    await editPage(v, rex, (e) => {
      e.reminder(id, { ...auto, notes: 'Bring the card' });
      e.reminderState(id, { muted: true });
    });
    await saved();
    // Has not seen the change yet, and derives the same later.
    expect(page(rex, other)?.doc.reminders[id]).toBeUndefined();
    await editPage(other, rex, (e) => e.reminder(id, auto, { from }));
    await saved();
    expect(record('Family/Rex').reminders[id]?.v?.notes).toBe('Bring the card');

    // On top of a later change it is a change of its own.
    await editPage(v, rex, (e) => e.reminder(id, { ...auto, due: '2027-06-01' }, { from }));
    expect(page(rex)?.doc.reminders[id]?.v?.due).toBe('2027-06-01');
    await editPage(v, rex, (e) => e.reminder(id, null, { from }));
    expect(page(rex)?.doc.reminders[id]?.del).toBe(true);
    expect(page(rex)?.doc.reminderState[id]?.v?.muted).toBe(true);
  });

  it('merges file entries, and never keeps sensitive values in them', async () => {
    const extracted = { breed: 'Beagle', passportNumber: 'X123' };
    await editPage(v, rex, (e) => {
      e.file('f', { docType: 'family.pet-vaccination', extracted });
      e.file('f', { summary: 'Shots' });
      e.order('f', 3);
      e.folder('d', { slot: 'a' });
      e.removed('g');
    });
    const doc = page(rex)?.doc;
    expect(doc?.files['f']?.v).toMatchObject({
      docType: 'family.pet-vaccination',
      summary: 'Shots',
      extracted: { breed: 'Beagle' },
    });
    expect(doc?.files['f']?.v?.extracted).toEqual({ breed: 'Beagle' });
    expect([doc?.order['f']?.v, doc?.folders['d']?.v, doc?.removed['g']?.v]).toEqual([
      3,
      { slot: 'a' },
      true,
    ]);
  });

  it('gives an entry to a file that came into the page without one', async () => {
    const id = await uploadTo(v, { to: 'page', pageId: rex }, new File(['x'], 'a.txt'), {
      source: 'upload',
    });
    // As when another client moved it here and stopped.
    const recordId = page(rex)?.recordId ?? '';
    const stray = await uploadTo(v, { to: 'inbox' }, new File(['y'], 'b.txt'), {
      source: 'scan',
      docType: 'family.pet-vaccination',
    });
    const folderId = page(rex)?.folderId ?? '';
    const inbox = w.file('Home/Inbox')?.id ?? '';
    await app.drive.update(stray, { addParents: [folderId], removeParents: [inbox] });
    await v.feed.poll();
    expect(v.docs.get<PageDoc>(recordId)?.files[stray]).toBeUndefined();
    await editPage(v, rex, (e) => e.notes('x'));
    expect(page(rex)?.doc.files[stray]?.v).toMatchObject({
      docType: 'family.pet-vaccination',
      source: 'scan',
      addedBy: ann.permissionId,
    });
    expect(page(rex)?.doc.files[id]?.v?.source).toBe('upload');
    expect((await events()).at(-1)).toMatchObject({ data: { keys: ['notes'] } });
  });

  it('an account number is sensitive and goes with its account', async () => {
    const account = { name: 'Vet', serviceType: 'Vet', folderId: null, notes: '' };
    await editPage(v, rex, (e) => {
      e.account('a', account);
      e.accountNumber('a', ' 42 ');
    });
    expect(page(rex)?.doc.accountNumbers['a']).toMatchObject({ v: '42', sensitive: true });
    await editPage(v, rex, (e) => e.account('a', null));
    expect(page(rex)?.doc.accountNumbers['a']).toMatchObject({ v: null, del: true });
    expect((await events()).at(-1)?.data).toEqual({ keys: ['accounts', 'accountNumbers'] });
  });

  it('keeps the edit when only the name of the folder could not follow', async () => {
    const folderId = page(rex)?.folderId ?? '';
    google503(folderId);
    await editPage(v, rex, (e) => e.title('Rexy'));
    await saved();
    expect(record('Family/Rex').title.v).toBe('Rexy');
    await editPage(v, rex, (e) => e.notes('again'));
    expect(w.file('Home/Family/Rexy')?.id).toBe(folderId);
  });
  const google503 = (id: string) =>
    w.google.fail((r) => r.method === 'GET' && r.url.includes(id), 'network');

  it('a viewer cannot edit, and a hidden page is not there', async () => {
    await w.share(app, ref.id, 'reader', bob);
    const viewer = await openVault(await w.app(bob), { ...ref, role: 'partial' });
    const edit = (id: string) => editPage(viewer, id, (e) => e.notes('x'));
    await expect(edit(rex)).rejects.toMatchObject({ kind: 'no-access' });
    await expect(edit('nowhere')).rejects.toMatchObject({ kind: 'no-access' });
    expect(record('Family/Rex').notes).toBeUndefined();
  });

  it('a title is needed', async () => {
    const edit = editPage(v, rex, (e) => e.title('  '));
    await expect(edit).rejects.toBeInstanceOf(RangeError);
  });
});

describe('sensitive fields', () => {
  let bee: string;
  beforeEach(async () => {
    const fields = { passportNumber: 'X1', phone: '123' };
    bee = await createPage(v, { type: 'family.person', title: 'Bee', fields });
    await saved();
  });
  const fields = () => record('Family/Bee').fields;
  const text = () => JSON.stringify(record('Family/Bee'));

  async function lockFields() {
    const [vaultDoc] = v.model.items('vaultdoc');
    await v.docs.edit({ fileId: vaultDoc?.id ?? '' }, (e) => e.set(['locks'], { v: 1 }));
    expect(v.model.locked.value).toBe(true);
  }

  it('are marked, also when no type of the page declares them', async () => {
    expect(fields()['passportNumber']).toMatchObject({ v: 'X1', sensitive: true });
    expect(fields()['phone']).not.toHaveProperty('sensitive');
    await editPage(v, bee, (e) => e.field('policyNumber', 'P1'));
    expect(page(bee)?.doc.fields['policyNumber']).toMatchObject({ v: 'P1', sensitive: true });
  });

  it('are sealed while locked fields are on, and sealed once', async () => {
    await lockFields();
    fieldLock.value = testFieldLock();
    await editPage(v, bee, (e) => {
      e.field('passportNumber', 'X2');
      e.field('phone', '456');
      e.accountNumber('a', '42');
    });
    await saved();
    expect(fields()['passportNumber']).toMatchObject({ v: null, sensitive: true, e: { k: 'k1' } });
    expect(fields()['phone']).toMatchObject({ v: '456' });
    expect(text()).not.toContain('X2');
    expect(text()).not.toContain('"42"');
    const open = () => page(bee) as Page;
    readField(open(), 'passportNumber');
    readAccountNumber(open(), 'a');
    await saved();
    expect(readField(open(), 'passportNumber')).toEqual({ state: 'value', v: 'X2' });
    expect(readAccountNumber(open(), 'a')).toEqual({ state: 'value', v: '42' });
    const before = fields()['passportNumber'];
    await editPage(v, bee, (e) => e.field('passportNumber', 'X2'));
    await saved();
    expect(fields()['passportNumber']).toEqual(before);
    await editPage(v, bee, (e) => e.field('passportNumber', null));
    expect(readField(open(), 'passportNumber')).toEqual({ state: 'empty' });
  });

  it.each(['full', 'partial'] as const)('a %s member writes none without the key', async (role) => {
    await lockFields();
    await saved();
    const at = await member(role, role === 'full' ? ref.id : w.file('Home/Family')?.id, true);
    expect(at.role).toBe(role);
    const before = text();
    const edit = editPage(at, bee, (e) => e.field('passportNumber', 'X2'));
    await expect(edit).rejects.toBeInstanceOf(LockedFields);
    await saved();
    expect(text()).toBe(before);
    await editPage(at, bee, (e) => e.field('phone', '789'));
    await saved();
    expect(fields()['phone']?.v).toBe('789');
  });

  it('are not written while nobody can tell whether they are locked', async () => {
    await lockFields();
    await saved();
    const vaultDoc = v.model.items('vaultdoc')[0]?.id ?? '';
    await app.drive.replaceText(vaultDoc, '{"schema":1,"ki', 'application/json');
    const other = await w.open(ann, ref);
    expect(other.model.vault.value).toBeNull();
    const edit = editPage(other, bee, (e) => e.field('passportNumber', 'plain-secret'));
    await expect(edit).rejects.toBeInstanceOf(LockedFields);
    await saved();
    expect(text()).not.toContain('plain-secret');
  });

  it('nothing of an edit is written without the key', async () => {
    await lockFields();
    const before = text();
    for (const value of ['X2', null]) {
      const edit = editPage(v, bee, (e) => {
        e.notes('also this');
        e.field('passportNumber', value);
      });
      await expect(edit).rejects.toBeInstanceOf(LockedFields);
    }
    const create = createPage(v, {
      type: 'family.person',
      title: 'Cee',
      fields: { nationalId: 'N1' },
    });
    await expect(create).rejects.toBeInstanceOf(LockedFields);
    await editPage(v, bee, (e) => e.field('passportNumber', 'X2')).catch(() => {});
    await saved();
    expect(text()).toBe(before);
    await editPage(v, bee, (e) => e.field('phone', '789'));
    expect(page(bee)?.doc.fields['phone']?.v).toBe('789');
  });
});

describe('changeType', () => {
  it('moves the page to another category, with the tags of all that is in it', async () => {
    const id = await createPage(v, { type: 'family.person', title: 'Bee' });
    const dest = { to: 'page', pageId: id } as const;
    const file = await uploadTo(v, dest, new File(['x'], 'a.txt'), { source: 'upload' });
    await changeType(v, id, 'contacts.person');
    await saved();
    expect(inside('Family')).toEqual(['Family']);
    expect(inside('Contacts/Bee')).toEqual([
      'Contacts/Bee',
      'Contacts/Bee/a.txt',
      'Contacts/Bee/page.json',
    ]);
    for (const path of inside('Contacts/Bee')) {
      expect(w.file(`Home/${path}`)?.appProperties['vf.cat']).toBe('contacts');
    }
    const { appProperties } = w.file('Home/Contacts/Bee/page.json') ?? {};
    expect(appProperties?.['vf.type']).toBe('contacts.person');
    expect(page(id)).toMatchObject({ category: 'contacts' });
    expect(v.model.files.value.get(file)?.pageId).toBe(id);
    expect((await events()).at(-1)).toMatchObject({
      type: 'page.move',
      data: { from: 'family.person', to: 'contacts.person' },
    });
    await changeType(v, id, 'contacts.company');
    expect(await types()).toContain('page.type');
    await expect(changeType(v, id, 'contacts.alien')).rejects.toBeInstanceOf(RangeError);
  });

  it('is finished by the next edit when the folder did not follow', async () => {
    const id = await createPage(v, { type: 'family.person', title: 'Bee' });
    await saved();
    const folderId = page(id)?.folderId ?? '';
    w.google.fail((r) => r.method === 'GET' && r.url.includes(folderId), 'network');
    await expect(changeType(v, id, 'contacts.person')).rejects.toMatchObject({ kind: 'offline' });
    expect(w.file('Home/Family/Bee')).toBeDefined();
    await changeType(v, id, 'contacts.person');
    expect(w.file('Home/Contacts/Bee')?.id).toBe(folderId);
  });

  it('a partial member cannot take a page out of their category', async () => {
    const id = await createPage(v, { type: 'family.person', title: 'Bee' });
    await saved();
    const partial = await member('partial', w.file('Home/Family')?.id);
    await expect(changeType(partial, id, 'contacts.person')).rejects.toMatchObject({
      kind: 'no-access',
    });
    // Not into a category they can only read, either.
    await w.share(app, w.file('Home/Contacts')?.id ?? '', 'reader', bob);
    await partial.feed.ingest([w.file('Home/Contacts')?.id ?? '']);
    await expect(changeType(partial, id, 'contacts.person')).rejects.toMatchObject({
      message: expect.stringContaining('read-only'),
    });
    await saved();
    expect(record('Family/Bee').type.v).toBe('family.person');
    await changeType(partial, id, 'family.pet');
    await saved();
    expect(record('Family/Bee').type.v).toBe('family.pet');
  });
});

describe('archive, trash and restore', () => {
  let rex: string;
  let file: string;
  beforeEach(async () => {
    rex = await createPage(v, { type: 'family.pet', title: 'Rex' });
    const dest = { to: 'page', pageId: rex } as const;
    file = await uploadTo(v, dest, new File(['x'], 'a.txt'), { source: 'upload' });
    await w.clock.advance(2 * MINUTE);
  });

  it('archives and brings back', async () => {
    await archivePage(v, rex, true);
    expect(page(rex)?.doc.archived.v).toBe(true);
    await archivePage(v, rex, false);
    expect(await types()).toEqual(['page.archive', 'page.restore']);
  });

  it('goes at once, also right after it was made', async () => {
    const made = await createPage(v, { type: 'family.pet', title: 'Tom' });
    await w.clock.advance(5000);
    expect(w.file('Home/Family/Tom/page.json')).toBeDefined();
    await trashPage(v, made);
    expect(v.model.pages.value.has(made)).toBe(false);
    await w.clock.advance(5 * 60_000);
    expect(v.model.pages.value.has(made)).toBe(false);
    await restorePage(v, made);
    expect(v.model.pages.value.get(made)?.title).toBe('Tom');
  });

  it('trashes a page of one own with its files, and restores it', async () => {
    await trashPage(v, rex);
    expect([page(rex), v.model.files.value.get(file)]).toEqual([undefined, undefined]);
    expect(inside('Family')).toEqual(['Family']);
    const other = await w.open(ann, ref);
    expect(page(rex, other)).toBeUndefined();
    await restorePage(other, rex);
    expect(page(rex, other)?.title).toBe('Rex');
    expect(other.model.files.value.get(file)?.entry?.source).toBe('upload');
    await v.feed.poll();
    expect(page(rex)?.title).toBe('Rex');
    expect(await events()).toMatchObject([{ type: 'page.trash', title: 'Rex' }]);
    await expect(restorePage(v, 'nowhere')).rejects.toMatchObject({ kind: 'no-access' });
  });

  it('marks a page of somebody else, which hides it for everybody', async () => {
    const full = await member('full');
    expect(full.role).toBe('full');
    await trashPage(full, rex);
    await saved();
    expect(inside('Family/Rex')).toHaveLength(3);
    expect(page(rex, full)).toBeUndefined();
    await v.feed.poll();
    expect([page(rex), v.model.files.value.get(file)]).toEqual([undefined, undefined]);
    await restorePage(v, rex);
    expect(page(rex)?.title).toBe('Rex');
    await saved();
    await full.feed.poll();
    expect(page(rex, full)?.title).toBe('Rex');
    // Nothing to bring back.
    const before = (await events()).length;
    await restorePage(v, rex);
    expect(await events()).toHaveLength(before);
  });
});

describe('reorderPages', () => {
  it('writes positions of pages of that category only', async () => {
    const [a, b, c] = [
      await createPage(v, { type: 'family.pet', title: 'A' }),
      await createPage(v, { type: 'family.pet', title: 'B' }),
      await createPage(v, { type: 'contacts.person', title: 'C' }),
    ];
    await reorderPages(v, 'family', [b, c, a]);
    await saved();
    expect(w.json<VaultDoc>('Home/vault.json').order).toMatchObject({
      [b]: { v: 0 },
      [a]: { v: 1 },
    });
    expect(w.json<VaultDoc>('Home/vault.json').order).not.toHaveProperty(c);
    const partial = await member('partial', w.file('Home/Family')?.id);
    await expect(reorderPages(partial, 'family', [a, b])).rejects.toMatchObject({
      kind: 'no-access',
    });
  });
});
