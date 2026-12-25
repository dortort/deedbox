import type { FakeUser } from '@deedbox/fake-google';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { testFieldLock } from '../../test/fieldLock.ts';
import { readPdf } from '../../test/pdf.ts';
import { seedVault } from '../../test/seed.ts';
import type { SeedRole, VaultSpec } from '../../test/seed.ts';
import { world } from '../../test/world.ts';
import type { World } from '../../test/world.ts';
import { unpack } from '../../test/zip.ts';
import type { DeviceOptions } from '../../test/device.ts';
import { followConnection } from '../core/online.ts';
import { settle } from '../core/testing.ts';
import { GoogleError } from '../google/http.ts';
import { saveSummary } from '../summary/save.ts';
import * as vcard from '../vcard/write.ts';
import { fieldLock } from '../vault/fieldLock.ts';
import { openContent } from '../vault/content.ts';
import { connect } from '../vault/ops/connections.ts';
import { createFolder, linkFile, uploadTo } from '../vault/ops/files.ts';
import { editPage } from '../vault/ops/pages.ts';
import type { AccessDoc } from '../vault/formats.ts';
import type { OpenVault } from '../vault/open.ts';
import { prefsOf } from '../vault/privateStore.ts';
import { readTags } from '../vault/tags.ts';
import { exportHousehold } from './export.ts';
import type { ExportOptions, ExportProgress } from './export.ts';
import type { ExportedHousehold } from './records.ts';
import { sizeOfExport } from './plan.ts';

vi.mock('../pdf/fonts.ts', () => import('../../test/pdf.ts'));
vi.mock('../vcard/write.ts', { spy: true });
vi.mock('../pdf/draw.ts', () => import('../../test/pdf.ts'));
// Each test makes a household through the app and exports it, most of them with a real PDF.
vi.setConfig({ testTimeout: 60_000 });

const household: VaultSpec = {
  name: 'Rivers',
  pages: [
    {
      id: 'sam',
      type: 'family.person',
      title: 'Sam Rivers',
      fields: { birthDate: '1980-05-04', passportNumber: '533380006' },
      notes: 'The passport 533 380 006 is in the safe.',
      files: [{ name: 'Passport.pdf', docType: 'family.passport' }],
    },
    {
      id: 'home',
      type: 'insurance.home',
      title: 'Home / flood',
      files: [{ name: 'Policy.pdf', content: new Uint8Array(70_000).map((_, i) => i % 251) }],
    },
    { id: 'home2', type: 'insurance.home', title: 'Home / flood', files: [{ name: 'Policy.pdf' }] },
    {
      id: 'alarm',
      type: 'passwords.code',
      title: 'Alarm',
      fields: { code: '471188' },
      files: [{ name: 'Codes 471188.txt', content: 'secret' }],
    },
    {
      id: 'lena',
      type: 'contacts.person',
      title: 'Dr Lena Okafor',
      fields: { phone: '+44 20 7946 0018' },
      notes: 'Mornings only',
    },
  ],
  inbox: [{ name: 'Scan 14.pdf' }, { name: 'Empty.txt', content: '' }],
};

let w: World;
let ann: FakeUser;
beforeEach(() => {
  vi.stubGlobal('document', { baseURI: 'https://deedbox.test/app/' });
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  w = world();
  ann = w.person('ann');
});
afterEach(() => {
  followConnection(new EventTarget(), () => true)();
  fieldLock.value = null;
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

async function open(
  spec: VaultSpec = household,
  o: { as?: SeedRole } & Partial<DeviceOptions> = {},
): Promise<OpenVault> {
  const { as, ...device } = o;
  return w.open(ann, await seedVault(w.google, ann, spec, as ? { as } : {}), device);
}

const bytesOf = async (zip: ReadableStream<Uint8Array>) =>
  new Uint8Array(await new Response(zip).arrayBuffer());

function start(v: OpenVault, o: Partial<ExportOptions> & { signal?: AbortSignal } = {}) {
  const { signal = new AbortController().signal, ...options } = o;
  return exportHousehold(v, { name: 'Rivers', sensitive: true, ...options }, signal);
}

async function made(v: OpenVault, sensitive = true) {
  const { zip, missing } = start(v, { sensitive });
  const files = await unpack(await bytesOf(zip));
  const json = JSON.parse(files.get('Records.json')?.toString() ?? '') as ExportedHousehold;
  return { files, json, missing, text: (path: string) => files.get(path)?.toString() ?? '' };
}

const recordIn = (json: ExportedHousehold, id: string) =>
  json.records.find((record) => (record as { id: string }).id === id) as Record<string, unknown>;

/** What Drive has under this ID. */
const inDrive = (id: string) => Buffer.from(w.google.files.get(id)?.content ?? []);
const fileId = (v: OpenVault, pageId: string | null, name: string) =>
  [...v.model.files.value.values()].find((f) => f.pageId === pageId && f.item.name === name)?.id ??
  '';
const isDownload = (id: string) => (r: Request) =>
  r.url.includes(`/files/${id}`) && r.url.includes('alt=media');

/** The start of a file, and then nothing more. */
function broken(content: Uint8Array): Response {
  let sent = false;
  const body = new ReadableStream<Uint8Array>({
    async pull(out) {
      if (!sent) {
        sent = true;
        out.enqueue(content);
        return;
      }
      // An error at once would also take back what nobody has read yet.
      await new Promise((resolve) => setTimeout(resolve, 50));
      out.error(new TypeError('network error'));
    },
  });
  return new Response(body);
}

const rest = ['Contacts.vcf', 'Family summary.pdf', 'Records.json'];

describe('the ZIP', () => {
  it('holds every document as it is in Drive, in folders by category and record', async () => {
    const v = await open();
    const folder = await createFolder(v, 'home', 'Claims');
    const claim = new File([new Uint8Array([0, 255, 10, 13])], 'Claim é.jpg', {
      type: 'image/jpeg',
    });
    await uploadTo(v, { to: 'page', pageId: 'home', folderId: folder }, claim, {
      source: 'upload',
    });
    await w.clock.advance(1000);
    const other = new File(['the old one'], 'passport.PDF', { type: 'application/pdf' });
    await uploadTo(v, { to: 'page', pageId: 'sam' }, other, { source: 'upload' });
    await saveSummary(v, { sensitive: true });
    const { files, missing } = await made(v);
    expect([...files.keys()].toSorted()).toEqual(
      [
        ...rest,
        'Family/Sam Rivers/Passport.pdf',
        'Family/Sam Rivers/passport (2).PDF',
        'Inbox/Empty.txt',
        'Inbox/Scan 14.pdf',
        'Insurance/Home flood (2)/Policy.pdf',
        'Insurance/Home flood/Claims/Claim é.jpg',
        'Insurance/Home flood/Policy.pdf',
        'Passwords/Alarm/Codes 471188.txt',
      ].toSorted(),
    );
    expect(missing).toEqual([]);

    const packed = [...files]
      .filter(([path]) => !rest.includes(path))
      .map(([, content]) => content);
    const all = [...v.model.files.value.values()].filter(
      ({ item }) => !item.parents?.includes(v.id),
    );
    expect(packed).toHaveLength(all.length);
    const hex = (contents: Buffer[]) => contents.map((one) => one.toString('hex')).toSorted();
    expect(hex(packed)).toEqual(hex(all.map(({ id }) => inDrive(id))));
    expect(files.get('Insurance/Home flood/Policy.pdf')?.length).toBe(70_000);
    expect(sizeOfExport(v, true)).toEqual({
      files: all.length,
      bytes: packed.reduce((sum, { length }) => sum + length, 0),
    });
  });

  it('has a new summary, the records and the contacts', async () => {
    const v = await open();
    await connect(v, 'sam', 'lena', { label: 'Doctor' });
    await linkFile(v, fileId(v, 'home', 'Policy.pdf'), 'sam');
    await editPage(v, 'home', (e) => {
      const service = { name: 'Portal', serviceType: 'Online', folderId: null, notes: '' };
      e.account('a', service);
      e.accountNumber('a', '99887766');
      const reminder = { due: '2027-06-01', repeat: 'YEARLY', auto: null } as const;
      e.reminder('r', { title: 'Renew', notes: 'Ask Lena', notify: ['P7D'], ...reminder });
      e.archived(true);
    });
    const { files, json, text } = await made(v);
    const { pages } = await readPdf(
      new Blob([new Uint8Array(files.get('Family summary.pdf') ?? [])]),
    );
    expect(pages.map((page) => page.text).join('\n')).toContain('533380006');

    expect(json).toMatchObject({ format: 'deedbox-export', version: 1, household: 'Rivers' });
    expect(recordIn(json, 'sam')).toMatchObject({
      title: 'Sam Rivers',
      category: 'Family',
      type: { id: 'family.person' },
      archived: false,
      notes: 'The passport 533 380 006 is in the safe.',
      connections: [{ id: 'lena', title: 'Dr Lena Okafor', label: 'Doctor' }],
    });
    expect(recordIn(json, 'sam')['fields']).toContainEqual({
      key: 'passportNumber',
      label: expect.any(String),
      value: '533380006',
      sensitive: true,
    });
    const documents = recordIn(json, 'sam')['documents'] as { path: string }[];
    expect(documents.map(({ path }) => path)).toEqual([
      'Insurance/Home flood/Policy.pdf',
      'Family/Sam Rivers/Passport.pdf',
    ]);
    for (const { path } of documents) expect(files.has(path)).toBe(true);
    expect(recordIn(json, 'home')).toMatchObject({
      archived: true,
      accounts: [{ name: 'Portal', number: { value: '99887766', sensitive: true } }],
      reminders: [
        {
          title: 'Renew',
          due: '2027-06-01',
          notify: ['P7D'],
          repeat: 'YEARLY',
          notes: 'Ask Lena',
          muted: false,
        },
      ],
    });
    const waiting = new Set(json.inbox.map(({ path }) => path));
    expect(waiting).toEqual(new Set(['Inbox/Empty.txt', 'Inbox/Scan 14.pdf']));
    expect(text('Contacts.vcf')).toContain('FN:Dr Lena Okafor');
    expect(text('Contacts.vcf')).not.toContain('Sam Rivers\r\nN:');
  });

  it('leaves out what is sensitive, and says so', async () => {
    const v = await open();
    const { files, json, missing, text } = await made(v, false);
    expect([...files.keys()].filter((path) => path.startsWith('Passwords'))).toEqual([]);
    expect(missing).toEqual([]);
    expect(text('Not included.txt')).toContain(
      'Passwords/Alarm/Codes (left out).txt\r\nYou chose to leave out sensitive details.',
    );
    const everywhere = ['Records.json', 'Contacts.vcf', 'Not included.txt']
      .map((path) => text(path))
      .join('\n');
    expect(everywhere).not.toMatch(/533 ?380 ?006|471188/);
    expect(everywhere).toContain('The passport (left out) is in the safe.');
    expect(recordIn(json, 'sam')['fields']).toContainEqual(
      expect.objectContaining({ key: 'passportNumber', value: null, withheld: 'left out' }),
    );
    expect(recordIn(json, 'alarm')['documents']).toMatchObject([{ path: null }]);
    expect(sizeOfExport(v, false).files).toBe(sizeOfExport(v, true).files - 1);
    const { pages } = await readPdf(
      new Blob([new Uint8Array(files.get('Family summary.pdf') ?? [])]),
    );
    expect(pages.map((page) => page.text).join('\n')).not.toContain('533380006');
  });

  it('leaves it out wherever it is repeated, also in the text of another record', async () => {
    const company = {
      id: 'water',
      type: 'contacts.company',
      title: 'Clearwater',
      fields: { website: 'https://portal.example/a/99812345', phone: '+44 20 99812345' },
      notes: 'Showed them passport 533380006',
    };
    const v = await open({ ...household, pages: [...(household.pages ?? []), company] });
    await editPage(v, 'water', (e) => {
      const name = 'Water 99812345';
      e.account('a', { name, serviceType: name, folderId: null, notes: 'no 99812345' });
      e.accountNumber('a', '99812345');
    });
    const { files, json, text } = await made(v, false);
    const { pages } = await readPdf(
      new Blob([new Uint8Array(files.get('Family summary.pdf') ?? [])]),
    );
    const pdf = pages.map((page) => page.text).join('\n');
    for (const written of [pdf, text('Records.json'), text('Contacts.vcf')]) {
      expect(written).not.toMatch(/99812345|533380006/);
    }
    expect(recordIn(json, 'water')).toMatchObject({
      notes: 'Showed them passport (left out)',
      accounts: [{ name: 'Water (left out)', service: 'Water (left out)' }],
    });
    expect(text('Contacts.vcf')).toContain('URL:https://portal.example/a/(left out)');
  });

  it('shows what stays locked as locked', async () => {
    const v = await open();
    const [vault] = v.model.items('vaultdoc');
    fieldLock.value = testFieldLock();
    await v.docs.edit({ fileId: vault?.id ?? '' }, (e) => e.set(['locks'], { v: 1 }));
    await editPage(v, 'sam', (e) => e.field('passportNumber', '700000001'));
    expect(JSON.stringify((await made(v)).json)).toContain('700000001');
    fieldLock.value = null;
    const { json } = await made(v);
    expect(JSON.stringify(json)).not.toContain('700000001');
    expect(recordIn(json, 'sam')['fields']).toContainEqual(
      expect.objectContaining({ key: 'passportNumber', value: null, withheld: 'locked' }),
    );
  });

  it('of an empty household still has the records and the summary', async () => {
    const { files, json } = await made(await open({ name: 'Rivers' }));
    expect([...files.keys()].toSorted()).toEqual(['Family summary.pdf', 'Records.json']);
    expect(json.records).toEqual([]);
  });

  it('does without a summary that cannot be made', async () => {
    vi.unstubAllGlobals();
    const { files, missing } = await made(await open());
    expect(missing).toEqual([{ path: 'Family summary.pdf', reason: 'unmade' }]);
    expect(files.has('Family/Sam Rivers/Passport.pdf')).toBe(true);
  });
});

describe('who exports', () => {
  it.each<[SeedRole, boolean]>([
    ['full', true],
    ['partial-edit', false],
    ['partial-view', false],
  ])('%s', async (as, isFull) => {
    const v = await open(household, { as });
    const { files, json, missing } = await made(v);
    expect(missing).toEqual([]);
    expect(files.has('Family summary.pdf')).toBe(isFull);
    expect([...files.keys()].some((path) => path.startsWith('Inbox/'))).toBe(isFull);
    expect(files.get('Insurance/Home flood/Policy.pdf')).toEqual(
      inDrive(fileId(v, 'home', 'Policy.pdf')),
    );
    expect(json.records).toHaveLength(5);
  });

  /** A member who keeps only what `kept` says of all that was shared with them. */
  async function openPart(kept: (owner: OpenVault) => string[]): Promise<OpenVault> {
    const ref = await seedVault(w.google, ann, household, { as: 'partial-view' });
    const owner = await w.open(w.person('owner'), { ...ref, role: 'owner' });
    const member = owner.model.system<AccessDoc>('access').value?.members[ann.permissionId]?.v;
    const wanted = [member?.manifestId, ...kept(owner)];
    for (const { itemId, permissionId } of member?.grants ?? []) {
      if (!wanted.includes(itemId)) await owner.app.drive.permissions.delete(itemId, permissionId);
    }
    for (const id of wanted.slice(1)) await w.share(owner.app, id ?? '', 'reader', ann);
    return w.open(ann, ref);
  }

  it('somebody who sees one record gets that and nothing about the rest', async () => {
    const v = await openPart((owner) => [owner.model.pages.value.get('home')?.folderId ?? '']);
    const { files, json } = await made(v);
    expect([...files.keys()].toSorted()).toEqual([
      'Insurance/Home flood/Policy.pdf',
      'Records.json',
    ]);
    expect(json.records).toHaveLength(1);
  });

  it('somebody who sees a single document gets it in the folder of its category', async () => {
    const v = await openPart((owner) => [fileId(owner, 'home', 'Policy.pdf')]);
    const { files, json } = await made(v);
    expect([...files.keys()].toSorted()).toEqual(['Insurance/Policy.pdf', 'Records.json']);
    expect(json.records).toEqual([]);
    expect(json.otherDocuments).toMatchObject([{ path: 'Insurance/Policy.pdf' }]);
  });
});

describe('a download', () => {
  it('that breaks off goes on from the last byte', async () => {
    const ranges: (string | null)[] = [];
    let policy = '';
    const v = await open(household, {
      before(r) {
        if (policy !== '' && isDownload(policy)(r)) ranges.push(r.headers.get('range'));
      },
    });
    policy = fileId(v, 'home', 'Policy.pdf');
    const content = inDrive(policy);
    w.google.fail(isDownload(policy), broken(content.subarray(0, 30_000)));
    w.google.fail(isDownload(policy), 'network');
    const progress: ExportProgress[] = [];
    const { zip, missing } = start(v, { onProgress: (p) => progress.push(p) });
    const reading = bytesOf(zip);
    const advancing = setInterval(() => void w.clock.advance(1000), 50);
    const files = await unpack(await reading).finally(() => clearInterval(advancing));
    expect(files.get('Insurance/Home flood/Policy.pdf')?.equals(content)).toBe(true);
    expect(ranges).toEqual([null, 'bytes=30000-', 'bytes=30000-']);
    expect(missing).toEqual([]);
    const { bytes, files: count } = sizeOfExport(v, true);
    expect(progress.at(-1)).toMatchObject({ step: 'finishing', bytes, files: count });
  });

  it('does not double what has arrived when the rest comes with the whole file', async () => {
    const v = await open();
    const policy = fileId(v, 'home', 'Policy.pdf');
    const content = inDrive(policy);
    w.google.fail(isDownload(policy), broken(content.subarray(0, 30_000)));
    w.google.fail(isDownload(policy), new Response(new Uint8Array(content), { status: 200 }));
    const progress: ExportProgress[] = [];
    const { zip } = start(v, { onProgress: (p) => progress.push(p) });
    const reading = bytesOf(zip);
    const advancing = setInterval(() => void w.clock.advance(1000), 50);
    const files = await unpack(await reading).finally(() => clearInterval(advancing));
    expect(files.get('Insurance/Home flood/Policy.pdf')?.equals(content)).toBe(true);
    expect(progress.at(-1)?.bytes).toBe(sizeOfExport(v, true).bytes);
  });

  it('begins again when the file has changed meanwhile', async () => {
    const v = await open();
    const policy = fileId(v, 'home', 'Policy.pdf');
    w.google.fail(isDownload(policy), broken(inDrive(policy).subarray(0, 100)));
    await v.app.drive.replaceText(policy, 'The second edition', 'application/pdf');
    const { zip } = start(v);
    const reading = bytesOf(zip);
    const advancing = setInterval(() => void w.clock.advance(1000), 50);
    const files = await unpack(await reading).finally(() => clearInterval(advancing));
    expect(files.get('Insurance/Home flood/Policy.pdf')?.toString()).toBe('The second edition');
  });

  it('waits for as long as the browser has no connection', async () => {
    const browser = new EventTarget();
    let isOnline = true;
    let refused = 0;
    followConnection(browser, () => isOnline);
    const switchTo = (next: boolean) => {
      isOnline = next;
      browser.dispatchEvent(new Event(next ? 'online' : 'offline'));
    };
    const v = await open(household, {
      before(r) {
        if (isOnline) return;
        if (r.url.includes('alt=media')) refused += 1;
        throw new TypeError('Failed to fetch');
      },
    });
    switchTo(false);
    const { missing, zip } = start(v);
    const reading = bytesOf(zip);
    await vi.waitFor(() => expect(refused).toBe(3), 30_000);
    await w.clock.advance(3_600_000);
    expect(refused).toBe(3);
    switchTo(true);
    // The sign-in has ended meanwhile, as it does after an hour.
    await v.app.auth.renew();
    expect((await unpack(await reading)).has('Insurance/Home flood/Policy.pdf')).toBe(true);
    expect(missing).toEqual([]);
  });

  it('is spared for a document that this device already has', async () => {
    const v = await open();
    const policy = fileId(v, 'home', 'Policy.pdf');
    await openContent(v, policy);
    await settle();
    const before = w.google.requests.length;
    const { files } = await made(v);
    expect(files.get('Insurance/Home flood/Policy.pdf')).toEqual(inDrive(policy));
    const asked = w.google.requests.slice(before).map(({ url }) => url);
    expect(asked.filter((url) => url.includes(policy))).toEqual([]);
    // Nor does an export push out what the person has opened.
    expect((await v.app.cache.blobs()).map((copy) => copy.fileId)).toEqual([policy]);
  });
});

describe('what cannot be read', () => {
  const refusal = (reason: string) =>
    Response.json({ error: { errors: [{ reason }] } }, { status: 403 });

  it('is listed, and the rest is there', async () => {
    const v = await open();
    const id = (page: string | null, name: string) => fileId(v, page, name);
    w.google.fail(isDownload(id('home', 'Policy.pdf')), refusal('cannotDownloadAbusiveFile'));
    w.google.fail(isDownload(id('home2', 'Policy.pdf')), refusal('fileNotDownloadable'));
    await v.app.drive.delete(id(null, 'Scan 14.pdf'));
    const { files, json, missing, text } = await made(v);
    expect(missing.map(({ path, reason }) => [path, reason])).toEqual([
      ['Insurance/Home flood/Policy.pdf', 'broken'],
      ['Insurance/Home flood (2)/Policy.pdf', 'google'],
      ['Inbox/Scan 14.pdf', 'gone'],
    ]);
    for (const { path } of missing) {
      expect(files.has(path)).toBe(false);
      expect(text('Not included.txt')).toContain(path);
    }
    expect(text('Not included.txt')).toContain('https://drive.google.com/');
    expect(files.has('Inbox/Empty.txt')).toBe(true);
    expect(recordIn(json, 'home')['documents']).toMatchObject([{ name: 'Policy.pdf', path: null }]);
  });

  it('is also a record whose document is damaged, and its files are there', async () => {
    const ref = await seedVault(w.google, ann, household);
    const tagged = [...w.google.files.values()].map((file) => ({
      file,
      tags: readTags(file.appProperties),
    }));
    const damaged = tagged.find(({ tags }) => tags?.kind === 'record' && tags.id === 'home')?.file;
    if (!damaged) throw new Error('no record');
    const { app } = await w.open(ann, ref);
    await app.drive.replaceText(damaged.id, '{"id":"ho', 'application/json');
    const v = await w.open(ann, ref, { name: 'new' });
    expect(v.model.pages.value.has('home')).toBe(false);
    const { files, json, missing, text } = await made(v);
    const folder = 'Insurance/Home flood (2)';
    expect(missing).toEqual([
      { path: folder, reason: 'unreadable', link: expect.stringContaining('drive.google.com') },
    ]);
    expect(files.has(`${folder}/Policy.pdf`)).toBe(true);
    expect(text(`${folder}/page.json`)).toBe('{"id":"ho');
    expect(text('Not included.txt')).toContain(`${folder}\r\nThe file with the details`);
    expect(json.records).toHaveLength(4);
    const { pages } = await readPdf(
      new Blob([new Uint8Array(files.get('Family summary.pdf') ?? [])]),
    );
    expect(pages[0]?.text.replaceAll(/\s+/g, ' ')).toMatch(/details of 1 record are missing/);
    const bare = await made(v, false);
    expect(bare.files.has(`${folder}/page.json`)).toBe(false);
    expect(bare.missing).toHaveLength(1);
  });

  it('of a contact is left out, and the rest of the contact is there', async () => {
    const address = {
      lines: ['1 Quay'],
      city: 'Hull',
      region: '',
      postcode: '',
      country: 'England',
    };
    const fields = { address, email: 'nobody', website: 'not a site', phone: '+44 20 7946 0018' };
    const lena = { id: 'lena', type: 'contacts.person', title: 'Lena' };
    const v = await open({ name: 'Rivers', pages: [lena] });
    // As another program may write it.
    await v.docs.edit({ fileId: v.model.pages.value.get('lena')?.recordId ?? '' }, (e) => {
      for (const [key, value] of Object.entries(fields)) e.set(['fields', key], value);
    });
    const { files, missing, text } = await made(v);
    expect(missing).toEqual([]);
    expect(files.has('Family summary.pdf')).toBe(true);
    expect(text('Contacts.vcf')).toContain('TEL:+44 20 7946 0018');
    expect(text('Contacts.vcf')).toContain('ADR:;;1 Quay;Hull;;;\r\n');
    expect(text('Contacts.vcf')).not.toMatch(/EMAIL|URL/);
  });

  it('leaves the contacts out when they cannot be made', async () => {
    const v = await open();
    vi.spyOn(vcard, 'writeCard').mockImplementationOnce(() => {
      throw new RangeError('no such name');
    });
    const { files, missing } = await made(v);
    expect(missing).toEqual([{ path: 'Contacts.vcf', reason: 'unmade' }]);
    expect(files.has('Family/Sam Rivers/Passport.pdf')).toBe(true);
  });

  const cutOff = () =>
    new Response(
      new ReadableStream({
        pull(out) {
          out.error(new TypeError('network error'));
        },
      }),
    );

  it.each<[string, () => Response | 'network']>([
    ['has no answer', () => 'network'],
    ['breaks off before its first byte', cutOff],
  ])('is one document whose download always %s, while Google can be reached', async (_, answer) => {
    const v = await open();
    const policy = fileId(v, 'home', 'Policy.pdf');
    w.google.fail(isDownload(policy), answer(), 100);
    const { missing, zip } = start(v);
    const reading = bytesOf(zip);
    const advancing = setInterval(() => void w.clock.advance(30_000), 50);
    const files = await unpack(await reading).finally(() => clearInterval(advancing));
    expect(missing).toMatchObject([{ path: 'Insurance/Home flood/Policy.pdf', reason: 'broken' }]);
    expect(files.has('Insurance/Home flood (2)/Policy.pdf')).toBe(true);
  });
});

describe('an export ends as a whole', () => {
  it('when Google stays out of reach', async () => {
    const v = await open();
    w.google.fail(() => true, 'network', 1000);
    const { missing, zip } = start(v);
    const reading = bytesOf(zip);
    const advancing = setInterval(() => void w.clock.advance(30_000), 50);
    await expect(reading.finally(() => clearInterval(advancing))).rejects.toMatchObject({
      kind: 'offline',
    });
    expect(missing).toEqual([]);
  });

  it('when the person signs out', async () => {
    const v = await open();
    const { zip } = start(v);
    const reader = zip.getReader();
    await reader.read();
    await v.app.auth.signOut();
    const drain = async () => {
      while (!(await reader.read()).done);
    };
    await expect(drain()).rejects.toBeInstanceOf(GoogleError);
  });

  async function untilOneIsOnItsWay(signal?: AbortSignal) {
    const sent: string[] = [];
    const v = await open(household, { before: (r) => void sent.push(r.url) });
    // Opening goes on to read the preferences by itself, and that is no request of the export.
    await vi.waitFor(
      () => expect(prefsOf(v.app).value.value?.vaults?.[v.id]).toBeDefined(),
      30_000,
    );
    const slow = fileId(v, 'home', 'Policy.pdf');
    let isAsked = false;
    w.google.delay((r) => isDownload(slow)(r) && (isAsked = true), 1_000_000);
    const reader = start(v, signal && { signal }).zip.getReader();
    const drain = (async () => {
      while (!(await reader.read()).done);
    })();
    drain.catch(() => {});
    await vi.waitFor(() => expect(isAsked).toBe(true), 30_000);
    return { drain, reader, sent };
  }

  /** `stop` itself must not send anything either, so what was sent is counted before it. */
  async function expectSilence(sent: string[], stop: () => Promise<void>): Promise<void> {
    const before = [...sent];
    await stop();
    await settle();
    expect(sent).toEqual(before);
  }

  it('and at once when it is cancelled', async () => {
    const stopping = new AbortController();
    const { drain, sent } = await untilOneIsOnItsWay(stopping.signal);
    await expectSilence(sent, async () => {
      stopping.abort(new Error('enough'));
      await expect(drain).rejects.toThrow('enough');
    });
  });

  it('and at once when nobody reads it any more, as on a full disk', async () => {
    const { reader, sent } = await untilOneIsOnItsWay();
    await expectSilence(sent, () => reader.cancel());
  });
});
