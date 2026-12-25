import type { FakeUser } from '@deedbox/fake-google';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { testFieldLock } from '../../test/fieldLock.ts';
import { readPdf } from '../../test/pdf.ts';
import { seedVault } from '../../test/seed.ts';
import type { PageSpec, SeedRole, VaultSpec } from '../../test/seed.ts';
import { world } from '../../test/world.ts';
import type { World } from '../../test/world.ts';
import type { Json } from '../core/json.ts';
import { putMember } from '../sharing/roster.ts';
import { fieldLock } from '../vault/fieldLock.ts';
import type { AccessDoc } from '../vault/formats.ts';
import type { OpenVault } from '../vault/open.ts';
import { connect } from '../vault/ops/connections.ts';
import { linkFile, renameFile, trashFile } from '../vault/ops/files.ts';
import { archivePage, createPage, editPage, trashPage } from '../vault/ops/pages.ts';
import { readTags } from '../vault/tags.ts';
import { buildSummary } from './build.ts';
import { saveSummary } from './save.ts';
import { hashOf, savedSummary, sourceOf } from './state.ts';

vi.mock('../pdf/fonts.ts', () => import('../../test/pdf.ts'));
vi.mock('../pdf/draw.ts', () => import('../../test/pdf.ts'));

// Every summary is a whole PDF, which takes long on a busy machine.
vi.setConfig({ testTimeout: 60_000 });

const { signal } = new AbortController();
const PATH = 'Rivers/Family summary.pdf';
const pages: PageSpec[] = [
  {
    id: 'sam',
    type: 'family.person',
    title: 'Sam Rivers',
    fields: { relationship: 'Self', birthDate: '1980-05-04', passportNumber: '533380006' },
    notes: 'His passport is 533 380 006, in the desk',
    files: [{ name: 'Passport 533380006.pdf', docType: 'family.passport' }],
  },
  {
    id: 'home',
    type: 'insurance.home',
    title: 'Home insurance',
    fields: { insurer: 'Harbour Mutual', policyNumber: 'HM-7731902' },
    files: [{ name: 'Policy.pdf', docType: 'insurance.policy' }, { name: 'Photo.jpg' }],
  },
  {
    id: 'alarm',
    type: 'passwords.code',
    title: 'Alarm',
    fields: { opens: 'Front door', code: '4711' },
    notes: 'Say heron to the guard',
    files: [{ name: 'Panel.pdf' }],
  },
  {
    id: 'water',
    type: 'contacts.company',
    title: 'Clearwater',
    fields: { phone: '+44 20 7946 0000' },
  },
  { id: 'old', type: 'property.vehicle', title: 'Old Volvo', files: [{ name: 'Title.pdf' }] },
];
const spec: VaultSpec = { name: 'Rivers', pages, inbox: [{ name: 'Scan 7.pdf' }] };

let w: World;
let ann: FakeUser;
beforeEach(() => {
  vi.stubGlobal('document', { baseURI: 'https://deedbox.test/app/' });
  w = world();
  ann = w.person('ann', { name: 'Ann Rivers' });
});
afterEach(() => {
  vi.unstubAllGlobals();
  fieldLock.value = null;
});

const open = async (o: Partial<VaultSpec> = {}, as?: SeedRole): Promise<OpenVault> =>
  w.open(ann, await seedVault(w.google, ann, { ...spec, ...o }, as ? { as } : {}));

async function filled(as?: SeedRole): Promise<OpenVault> {
  const v = await open({}, as);
  await editPage(v, 'home', (e) => {
    const base = { notify: [], notes: '', auto: null };
    e.reminder('late', {
      ...base,
      notes: 'Quote HM-7731902',
      title: 'Pay HM-7731902',
      due: '2026-11-02',
      repeat: 'NONE',
    });
    e.reminder('yearly', { ...base, title: 'Renew', due: '2026-02-03', repeat: 'YEARLY' });
    e.reminderState('yearly', { doneThrough: '2026-02-03' });
    e.reminder('done', { ...base, title: 'Inventory', due: '2026-03-01', repeat: 'NONE' });
    e.reminderState('done', { doneThrough: '2026-03-01' });
    e.reminder('muted', { ...base, title: 'Compare prices', due: '2027-04-01', repeat: 'NONE' });
    e.reminderState('muted', { muted: true });
  });
  await editPage(v, 'water', (e) => {
    e.account('a1', {
      name: 'Mill Lane',
      serviceType: 'Water',
      folderId: null,
      notes: 'Quarterly',
    });
    e.accountNumber('a1', 'CW-90210');
  });
  await connect(v, 'home', 'sam', { label: 'Policyholder' });
  await linkFile(v, idOf(v, 'Policy.pdf'), 'sam');
  await archivePage(v, 'old', true);
  return v;
}

const idOf = (v: OpenVault, name: string) =>
  [...v.model.files.value.values()].find(({ item }) => item.name === name)?.id ?? '';
const flat = (text: string) => text.replaceAll(/\s+/g, ' ');
async function textOf(blob: Blob) {
  const { pages: found, title } = await readPdf(blob);
  return {
    title,
    pages: found.map(({ text }) => flat(text)),
    all: flat(found.map(({ text }) => text).join('\n')),
    links: found.flatMap(({ links }) => links),
  };
}
const build = async (v: OpenVault, sensitive = true) =>
  textOf(await buildSummary(v, { sensitive }, signal));
const isCurrent = async (v: OpenVault) =>
  readTags(savedSummary(v)?.item.appProperties)?.hash === (await hashOf(sourceOf(v)));

it.each<SeedRole | undefined>([undefined, 'full'])(
  'has every record and every file of the household, for a member with the role %s',
  async (as) => {
    const v = await filled(as);
    const { all, links, pages: found, title } = await build(v);
    expect(title).toBe('Family summary');
    expect(found[0]).toMatch(/Family summary Rivers Made on Jan 1, 2027.* by Ann Rivers/i);
    expect(found[0]).toContain('5 records and 6 documents');
    expect(found[1]).toMatch(/Contents People 3 Who has access 3 Family 4/);
    expect(found[1]).toContain('Nothing is kept yet under Finance, Property, Legal,');
    for (const page of v.model.pages.value.values()) {
      expect(all).toContain(page.title);
      expect(links).toContain(`https://deedbox.test/#/p/${page.id}`);
    }
    for (const { item } of v.model.files.value.values()) {
      expect(all).toContain(item.name);
      expect(links).toContain(item.webViewLink);
    }
    expect(all).toContain('ann@example.com');
    expect(all).toMatch(/Passport number 533380006 \(sensitive\)/);
    expect(all).toContain('His passport is 533 380 006, in the desk');
    expect(all).toMatch(/4711 \(sensitive\)/);
    expect(all).toMatch(/Mill Lane Water CW-90210 \(sensitive\) Quarterly/);
    expect(all).toMatch(/Connected with Sam Rivers \(Policyholder\)/);
    expect(all).toMatch(/Connected with Home insurance \(Policyholder\)/);
    expect(all).not.toContain('are locked');
  },
);

it('checks what is there, and lists reminders, contacts, the Inbox and archived records', async () => {
  const { all, pages: found } = await build(await filled());
  expect(all).toMatch(
    /Checklist: Insurance Record Here Still missing Home insurance Policy document Declarations page/i,
  );
  expect(all).toMatch(
    /Phone numbers and addresses Name Phone Email Address Clearwater \+44 20 7946 0000/,
  );
  expect(all).toMatch(
    /Reminders .*Nov 2, 2026 overdue Pay HM-7731902 Quote HM-7731902 Home insurance Once .*Feb 3, 2027 Renew Home insurance Every year/,
  );
  expect(all).not.toContain('Inventory');
  expect(all).not.toContain('Compare prices');
  expect(all).toMatch(/Inbox These documents wait to be filed\. Document Added Scan 7\.pdf/);
  expect(found.at(-1)).toMatch(/Archived records Old Volvo Vehicle · Property · Open in Deedbox/);
  expect(all).not.toMatch(/Checklist: Property/);
});

it('leaves out sensitive details, also where other texts repeat them', async () => {
  const { all } = await build(await filled(), false);
  expect(all).not.toMatch(/533 ?380 ?006|4711|HM-7731902|CW-90210|heron/);
  expect(all).toMatch(/Passport number Left out/);
  expect(all).toMatch(/His passport is \(left out\), in the desk/);
  expect(all).toMatch(/Passport \(left out\)\.pdf/);
  expect(all).toMatch(/Pay \(left out\) Quote \(left out\)/);
  expect(all).toContain('are left out of this summary');
  expect(all).not.toContain('(hidden)');
});

it('prints a household that has nothing yet', async () => {
  const { all, pages: found } = await build(await open({ pages: [], inbox: [] }));
  expect(found).toHaveLength(3);
  expect(all).toContain('0 records and 0 documents');
  expect(all).toMatch(/Who has access .*Ann Rivers ann@example\.com Owner Everything/);
});

it('prints values that are longer than a page', async () => {
  const words = Array.from({ length: 900 }, (_, i) => `word${i}`).join(' ');
  const code = 'X'.repeat(400);
  const page = { id: 'car', type: 'insurance.vehicle', title: 'Car' };
  const long = { ...page, fields: { insurer: `${words} ${code}` }, notes: words };
  const { all } = await build(await open({ pages: [long] }));
  for (const word of words.split(' ')) expect(all).toContain(word);
  expect(all.replaceAll(' ', '')).toContain(code);
});

async function lock(v: OpenVault): Promise<void> {
  const [file] = v.model.items('vaultdoc');
  const config = { v: 1, kid: 'k1' } as unknown as Json;
  await v.docs.edit({ fileId: file?.id ?? '' }, (e) => e.set(['locks'], config));
  fieldLock.value = testFieldLock();
  await editPage(v, 'alarm', (e) => e.field('code', '8080'));
}

it('prints locked fields as locked, until they are open', async () => {
  const v = await open();
  await lock(v);
  const opened = await build(v);
  expect(opened.all).toMatch(/8080 \(sensitive\)/);
  expect(opened.all).not.toContain('Locked');
  fieldLock.value = null;
  const { all } = await build(v);
  expect(all).not.toContain('8080');
  expect(all).toMatch(/Code Locked/);
  expect(all).toContain('Some details are locked');
});

it('never writes what is locked into the household, also while it is open here', async () => {
  const v = await open();
  await lock(v);
  await saveSummary(v, { sensitive: true });
  const { all } = await textOf(new Blob([w.file(PATH)?.content ?? new Uint8Array()] as BlobPart[]));
  expect(all).toMatch(/Code Locked/);
  // One that has not been sealed yet.
  expect(all).toMatch(/Passport number Locked/);
  expect(all).not.toMatch(/8080|\(sensitive\)/);
});

it('is one file with one ID, however often and by whomever it is saved', async () => {
  const v = await filled();
  const first = await saveSummary(v, { sensitive: true });
  expect(savedSummary(v)).toMatchObject({ id: first, status: 'filed', pageId: null });
  expect(w.tree().filter((path) => path.includes('ummary'))).toEqual([PATH]);
  expect(await isCurrent(v)).toBe(true);
  await v.docs.flush();

  const ref = { id: v.id, name: 'Rivers', driveId: null, role: 'owner' } as const;
  const other = await w.open(ann, ref);
  expect(await isCurrent(other)).toBe(true);
  await createPage(other, { type: 'family.pet', title: 'Biscuit' });
  expect(await isCurrent(other)).toBe(false);
  expect(await saveSummary(other, { sensitive: false })).toBe(first);
  expect(await isCurrent(other)).toBe(true);
  expect(w.tree().filter((path) => path.includes('ummary'))).toEqual([PATH]);
  const { all } = await textOf(await other.app.drive.content(first));
  expect(all).toContain('Biscuit');
  // Its own file is not one of the household's documents.
  expect(all).toContain('6 documents');
});

it('finds the summary that another device has just saved', async () => {
  const v = await open();
  const ref = { id: v.id, name: 'Rivers', driveId: null, role: 'owner' } as const;
  const other = await w.open(ann, ref);
  const id = await saveSummary(other, { sensitive: true });
  expect(savedSummary(v)).toBeNull();
  expect(await saveSummary(v, { sensitive: true })).toBe(id);
});

it('leaves one file when two devices save at the same time', async () => {
  const v = await open();
  const ref = { id: v.id, name: 'Rivers', driveId: null, role: 'owner' } as const;
  const other = await w.open(ann, ref);
  const options = { sensitive: true };
  await Promise.all([saveSummary(v, options), saveSummary(other, options)]);
  const inFolder = () => w.tree().filter((path) => path.includes('ummary'));
  expect(inFolder()).toEqual([PATH]);
  const id = await saveSummary(v, options);
  expect(await saveSummary(other, options)).toBe(id);
  expect(inFolder()).toEqual([PATH]);
});

it('makes a new one after the last was deleted, and leaves a filed copy alone', async () => {
  const v = await open();
  const first = await saveSummary(v, { sensitive: true });
  await v.app.drive.delete(first);
  const second = await saveSummary(v, { sensitive: true });
  expect(second).not.toBe(first);
  const { moveFile } = await import('../vault/ops/files.ts');
  await moveFile(v, second, { to: 'page', pageId: 'sam' });
  expect(savedSummary(v)).toBeNull();
  expect(await saveSummary(v, { sensitive: true })).not.toBe(second);
});

it.each<[string, (v: OpenVault) => Promise<unknown>]>([
  ['a value', (v) => editPage(v, 'sam', (e) => e.field('phone', '1'))],
  ['a deleted record', (v) => trashPage(v, 'old')],
  [
    'the name of the household',
    (v) => {
      const [file] = v.model.items('vaultdoc');
      return v.docs.edit({ fileId: file?.id ?? '' }, (e) => e.set(['name'], 'Lakes'));
    },
  ],
  [
    'who has access',
    async (v) => {
      const [file] = v.model.items('access');
      await v.docs.edit<AccessDoc>({ fileId: file?.id ?? '' }, (e, doc) => {
        const me = doc?.members[v.me]?.v;
        e.set(['members', v.me], { ...me, expiresAt: '2027-05-01T00:00:00.000Z' });
      });
    },
  ],
  ['a file name', (v) => renameFile(v, idOf(v, 'Policy.pdf'), 'New.pdf')],
  ['a deleted document in the Inbox', (v) => trashFile(v, idOf(v, 'Scan 7.pdf'))],
])('is out of date after a change of %s', async (_, change) => {
  const v = await open();
  await saveSummary(v, { sensitive: true });
  expect(await isCurrent(v)).toBe(true);
  await v.docs.flush();
  await v.feed.poll();
  expect(await isCurrent(v)).toBe(true);
  await change(v);
  expect(await isCurrent(v)).toBe(false);
});

it('stays up to date when only the agreement about legacy access changes', async () => {
  const v = await open();
  const legacy = { waitMonths: 6, confirmedAt: null, kitPrintedAt: null };
  await putMember(v, 'legacy:1', { name: 'Cleo', role: 'legacy', legacy });
  await saveSummary(v, { sensitive: true });
  const kitPrintedAt = '2027-01-01T00:00:00.000Z';
  await putMember(v, 'legacy:1', { legacy: { ...legacy, kitPrintedAt } });
  expect(await isCurrent(v)).toBe(true);
  await putMember(v, 'legacy:1', { name: 'Cleo Rivers' });
  expect(await isCurrent(v)).toBe(false);
});

it('does not say that a legacy contact can open the household', async () => {
  const v = await open({ pages: [], inbox: [] });
  await putMember(v, 'legacy:1', { name: 'Cleo', role: 'legacy' });
  const { all } = await build(v);
  expect(all).toContain('Cleo Legacy contact No access yet');
  expect(all).toContain('A legacy contact cannot open it yet');
  expect(all).not.toMatch(/No access yet No end date/);
});

it('stops in the middle, and then writes nothing', async () => {
  const v = await open();
  const stopping = new AbortController();
  const saving = saveSummary(
    v,
    { sensitive: true, onProgress: () => stopping.abort() },
    stopping.signal,
  );
  await expect(saving).rejects.toThrow(/abort/i);
  expect(w.file(PATH)).toBeUndefined();
  await expect(buildSummary(v, { sensitive: true }, stopping.signal)).rejects.toThrow(/abort/i);
});

it('is logged once it is there', async () => {
  const v = await open();
  const log = vi.spyOn(v, 'log');
  const id = await saveSummary(v, { sensitive: true });
  expect(log).toHaveBeenCalledExactlyOnceWith({ type: 'summary.save', file: id });
});
