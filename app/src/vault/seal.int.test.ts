import type { FakeUser } from '@deedbox/fake-google';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { DeviceOptions } from '../../test/device.ts';
import { readPdf } from '../../test/pdf.ts';
import { seedVault } from '../../test/seed.ts';
import type { SeedRole, VaultSpec } from '../../test/seed.ts';
import { world } from '../../test/world.ts';
import type { World } from '../../test/world.ts';
import { LockedFields } from '../core/errors.ts';
import type { Json } from '../core/json.ts';
import { settle } from '../core/testing.ts';
import { editExtraction, extractionOf } from '../inbox/extraction.ts';
import { openField } from '../inbox/plan.ts';
import { field, suggestion } from '../inbox/testing.ts';
import { searchIndex } from '../search/index.ts';
import { reconcileManifests } from '../sharing/manifests.ts';
import { dropMember } from '../sharing/roster.ts';
import { saveSummary } from '../summary/save.ts';
import { savedSummary } from '../summary/state.ts';
import { live } from '../sync/registers.ts';
import {
  fieldLock,
  numberKey,
  openSealed,
  readAccountNumber,
  readField,
  sealValue,
} from './fieldLock.ts';
import { newCode } from './fieldLockCode.ts';
import { newLocks, openKeys } from './fieldLockKeys.ts';
import type { Secret } from './fieldLockKeys.ts';
import {
  changeKey,
  changePassphrase,
  turnOff,
  turnOn,
  turnOnAgain,
  unlock,
} from './fieldLockSetup.ts';
import { isKnownOutside, locksOf } from './fieldLockState.ts';
import type { AcceptPlan, LocksConfig, PageDoc, Register, VaultDoc } from './formats.ts';
import type { Page } from './model.ts';
import type { OpenVault, VaultRef } from './open.ts';
import { editPage, restorePage, trashPage } from './ops/pages.ts';
import { outstanding, sealVault, uncleaned } from './seal.ts';

vi.mock('../pdf/fonts.ts', () => import('../../test/pdf.ts'));
vi.mock('../pdf/draw.ts', () => import('../../test/pdf.ts'));

// Each of them derives keys from passphrases, and some print a whole summary.
vi.setConfig({ testTimeout: 120_000, hookTimeout: 60_000 });

const MINUTE = 60_000;
const passphrase = 'heron under the harbour roof';
const other = 'lantern beside the old mill';

/** Every value here is sensitive and can be told from anything else. */
const SECRETS = ['533380006', 'HM-7731902', 'heron-4711', 'CW-90210', 'AV-5550123', 'BV-5550456'];
const spec: VaultSpec = {
  name: 'Rivers',
  pages: [
    {
      id: 'sam',
      type: 'family.person',
      title: 'Sam Rivers',
      fields: { relationship: 'Self', passportNumber: '533380006' },
      files: [{ name: 'Letter.pdf' }],
    },
    {
      id: 'home',
      type: 'insurance.home',
      title: 'Home insurance',
      fields: { insurer: 'Harbour Mutual', policyNumber: 'HM-7731902' },
    },
    { id: 'alarm', type: 'passwords.code', title: 'Alarm', fields: { code: 'heron-4711' } },
    { id: 'water', type: 'contacts.company', title: 'Clearwater' },
    { id: 'plain', type: 'insurance.vehicle', title: 'Old Volvo' },
  ],
  inbox: [{ name: 'scan.pdf' }],
};

let w: World;
let ann: FakeUser;
let ref: VaultRef;
let v: OpenVault;
let code: string;
let stopping: AbortController;

/** Tests change who is at work, and what one person unlocked must not serve the next. */
async function openAs(user: FakeUser, o: Partial<DeviceOptions> = {}): Promise<OpenVault> {
  fieldLock.value = null;
  if (user === bob) await w.pickAll(bob);
  return w.open(user, { ...ref, role: user === ann ? 'owner' : 'full' }, o);
}
/** Deriving a key takes real time, so nobody can tell beforehand how far the clock has to go. */
const inTime = async <T>(work: Promise<T>): Promise<T> => {
  const state = { isDone: false };
  void Promise.allSettled([work]).then(() => (state.isDone = true));
  while (!state.isDone) await w.clock.advance(20_000);
  return work;
};
const seal = (at = v) => inTime(sealVault(at, stopping.signal));
const start = (at = v, secrets = { passphrase, code }) =>
  inTime(turnOn(at, secrets, stopping.signal));
const unlocked = (at = v, secret: Secret = { passphrase }) =>
  inTime(unlock(at, secret, stopping.signal));
const page = (id: string, at = v) => at.model.pages.value.get(id) as Page;
const recordOf = (id: string) =>
  JSON.parse(new TextDecoder().decode(w.google.files.get(page(id).recordId)?.content)) as PageDoc;
const stored = (id: string, key: string) => recordOf(id).fields[key] as Register;
const read = async (id: string, key: string, at = v) => {
  await openSealed(page(id, at));
  return readField(page(id, at), key);
};
const vaultDoc = () => w.json<VaultDoc>('Rivers/vault.json');
const lockDoc = (at = v) => ({ fileId: at.model.items('vaultdoc')[0]?.id ?? '' });
const inboxId = (at = v) =>
  [...at.model.files.value.values()].find(({ status }) => status === 'inbox')?.id ?? '';

const drive = (user: FakeUser) => {
  const send = w.google.fetchFor(user, ['drive', 'drive.appdata']);
  return (path: string, init?: RequestInit) =>
    send(`https://www.googleapis.com/drive/v3/files/${path}`, init);
};
interface Revisions {
  revisions?: { id: string; keepForever?: boolean }[];
}

/** Each version of a file, the present one last. Reading an older one keeps it, as in Drive. */
async function versionsOf(user: FakeUser, fileId: string): Promise<Blob[]> {
  const send = drive(user);
  const { revisions = [] } = (await (await send(`${fileId}/revisions`)).json()) as Revisions;
  const found: Blob[] = [];
  for (const { id, keepForever } of revisions) {
    const url = `${fileId}/revisions/${id}`;
    const keep = { keepForever: true };
    const headers = { 'Content-Type': 'application/json' };
    const isHead = w.google.files.get(fileId)?.headRevisionId === id;
    if (!isHead && !keepForever) {
      await send(url, { method: 'PATCH', headers, body: JSON.stringify(keep) });
    }
    found.push(await (await send(`${url}?alt=media`)).blob());
  }
  return found;
}

/** Where a secret can still be read, by whoever can open the folder or has one of the devices. */
async function leaks(at = v, secrets = SECRETS): Promise<string[]> {
  const found: string[] = [];
  const look = (where: string, text: string) => {
    for (const secret of secrets) {
      if (text.replaceAll(/\s+/g, '').includes(secret)) found.push(`${secret} in ${where}`);
    }
  };
  for (const file of w.google.files.values()) {
    const { appProperties, id, mimeType, name, space } = file;
    look(`the name or tags of ${name}`, JSON.stringify([name, appProperties]));
    const isFolder = mimeType.endsWith('.folder');
    const versions =
      isFolder || space !== 'drive'
        ? [new Blob([file.content])]
        : await versionsOf(file.owner === ann.permissionId ? ann : bobOrAnn(file.owner), id);
    for (const [i, version] of versions.entries()) {
      const where = `version ${i + 1} of ${versions.length} of ${name}`;
      look(where, await version.text());
      if (name === 'Family summary.pdf') {
        look(where, (await readPdf(version)).pages.map(({ text }) => text).join(''));
      }
    }
  }
  look('the search index', JSON.stringify(searchIndex(at)));
  return found;
}
let bob: FakeUser;
const bobOrAnn = (id: string | null) => (id === bob.permissionId ? bob : ann);

async function setUp(as?: SeedRole): Promise<void> {
  w = world();
  ann = w.person(as ? 'owner' : 'ann', { name: 'Ann Rivers' });
  bob = w.person('bob', { name: 'Bob Rivers' });
  ref = await seedVault(w.google, as ? bob : ann, spec, as ? { as } : {});
  v = await openAs(ann);
  await editPage(v, 'water', (e) => {
    e.account('a1', { name: 'Mill Lane', serviceType: 'Water', folderId: null, notes: '' });
    e.accountNumber('a1', 'CW-90210');
  });
  // So that there is a version with a value that the record does not have any more.
  await editPage(v, 'plain', (e) => e.field('policyNumber', 'OLD-998877'));
  await w.clock.advance(5 * MINUTE);
  await editPage(v, 'plain', (e) => e.field('policyNumber', null));
  const read2 = field('policyNumber', 'AV-5550123', { sensitive: true, quote: 'No. AV-5550123' });
  const plan = {
    page: { id: 'home', create: null },
    fields: [field('policyNumber', 'BV-5550456', { sensitive: true })],
  } as unknown as AcceptPlan;
  await editExtraction(v, inboxId(), (e) => {
    e.set(['status'], 'ready');
    e.set(['suggestion'], suggestion({ fields: [read2] }) as unknown as Json);
    e.set(['accepted'], plan as unknown as Json);
  });
  await w.clock.advance(5 * MINUTE);
}

beforeEach(async () => {
  vi.stubGlobal('document', { baseURI: 'https://deedbox.test/app/' });
  stopping = new AbortController();
  code = await newCode();
});
afterEach(() => {
  stopping.abort();
  vi.unstubAllGlobals();
  fieldLock.value = null;
});

describe('turning locked fields on', () => {
  it('leaves no value anywhere in plain text, and every value readable with the key', async () => {
    await setUp();
    await inTime(saveSummary(v, { sensitive: true }));
    expect(await leaks()).not.toEqual([]);
    await start();
    await seal();

    expect(await leaks(v, [...SECRETS, 'OLD-998877'])).toEqual([]);
    expect(live(vaultDoc().sealing ?? {})).toEqual({});
    expect(outstanding(v)).toEqual([]);
    expect(await read('sam', 'passportNumber')).toEqual({ state: 'value', v: '533380006' });
    expect(readField(page('home'), 'insurer')).toEqual({ state: 'value', v: 'Harbour Mutual' });
    await openSealed(page('water'));
    expect(readAccountNumber(page('water'), 'a1')).toEqual({ state: 'value', v: 'CW-90210' });
    const extraction = extractionOf(v, inboxId())?.doc;
    const [suggested] = extraction?.suggestion?.v?.fields ?? [];
    const [accepted] = extraction?.accepted?.v?.fields ?? [];
    expect(suggested).toMatchObject({ value: null, quote: null });
    expect(await openField(inboxId(), suggested as never)).toMatchObject({
      value: 'AV-5550123',
      quote: 'No. AV-5550123',
    });
    expect(await openField(inboxId(), accepted as never)).toMatchObject({ value: 'BV-5550456' });
    const summary = savedSummary(v);
    const text = await readPdf(new Blob([w.google.files.get(summary?.id ?? '')?.content ?? '']));
    expect(text.pages.map((one) => one.text).join('')).toContain('Locked');

    // The key is for whoever knows one of the two secrets, on any device.
    v = await openAs(ann);
    expect(readField(page('sam'), 'passportNumber')).toEqual({ state: 'locked' });
    await unlocked(v, { code });
    expect(await read('sam', 'passportNumber')).toEqual({ state: 'value', v: '533380006' });
  });

  it('writes nothing more once everything is done', async () => {
    await setUp();
    await start();
    await seal();
    const before = w.google.requests.length;
    await seal();
    expect(w.google.requests.slice(before)).toEqual([]);
  });

  it('keeps the author and nearly the time of a value, so that a newer one still wins', async () => {
    await setUp();
    const before = stored('sam', 'passportNumber');
    await start();
    await seal();
    const { by, e, t, v: value } = stored('sam', 'passportNumber');
    expect({ by, value }).toEqual({ by: before.by, value: null });
    expect(e).toBeDefined();
    expect(Date.parse(t) - Date.parse(before.t)).toBe(1);
  });

  it('two people who do it at once end with one key', async () => {
    await setUp('full');
    const bobs = await openAs(bob);
    const theirs = { passphrase: other, code: await newCode() };
    const both = [
      turnOn(v, { passphrase, code }, stopping.signal),
      turnOn(bobs, theirs, stopping.signal),
    ];
    const ends = await inTime(Promise.allSettled(both));
    expect(ends.map(({ status }) => status).toSorted()).toEqual(['fulfilled', 'rejected']);
    const kid = locksOf(vaultDoc())?.kid;
    expect(fieldLock.value?.kid).toBe(kid);
    const annWon = ends[0]?.status === 'fulfilled';
    await seal(annWon ? v : bobs);
    expect(await leaks(annWon ? v : bobs)).toEqual([]);
    expect(stored('sam', 'passportNumber').e?.k).toBe(kid);
  });

  it('is refused when they are on already', async () => {
    await setUp();
    await start();
    await expect(start()).rejects.toMatchObject({ problem: 'overtaken' });
  });

  it('nobody can write a sensitive value before the key is confirmed', async () => {
    await setUp();
    const turning = turnOn(v, { passphrase, code }, stopping.signal);
    await vi.waitFor(() => expect(v.model.locked.value).toBe(true), 10_000);
    expect(fieldLock.value).toBeNull();
    await expect(
      editPage(v, 'sam', (e) => e.field('passportNumber', '111')),
    ).rejects.toBeInstanceOf(LockedFields);
    await inTime(turning);
    await editPage(v, 'sam', (e) => e.field('passportNumber', '999111000'));
    await seal();
    expect(await leaks(v, [...SECRETS, '999111000'])).toEqual([]);
  });

  describe.each([true, false])(
    // A whole run takes about 95.
    'when it breaks off, and the last answer arrived: %s',
    (answered) => {
      it.each([2, 5, 12, 30, 55, 85])('after %d requests', async (n) => {
        await setUp();
        await inTime(saveSummary(v, { sensitive: true }));
        const dying = w.dying(n, answered);
        dying.state.armed = false;
        const broken = await openAs(ann, dying);
        await w.clock.advance(5 * MINUTE);
        dying.state.armed = true;
        const breaking = new AbortController();
        const work = turnOn(broken, { passphrase, code }, breaking.signal)
          .then(() => sealVault(broken, breaking.signal))
          .catch(() => {});
        const isOver = { value: false };
        void work.finally(() => (isOver.value = true));
        while (!dying.state.dead && !isOver.value) await w.clock.advance(20_000);
        breaking.abort();
        broken.feed.stop();
        await work;
        expect(dying.state.dead).toBe(true);

        v = await openAs(ann);
        if (locksOf(v.model.vault.value)) await unlocked();
        else await start();
        await seal();
        expect(await leaks()).toEqual([]);
        expect(uncleaned(v)).toEqual({});
        expect(await read('sam', 'passportNumber')).toEqual({ state: 'value', v: '533380006' });
        expect(await read('alarm', 'code')).toEqual({ state: 'value', v: 'heron-4711' });
      });
    },
  );

  it('a device without the key deletes the old versions of what another one has sealed', async () => {
    await setUp();
    await start();
    // It ends before the time after which old versions may go.
    const breaking = new AbortController();
    const work = sealVault(v, breaking.signal).catch(() => {});
    await w.clock.advance(20_000);
    breaking.abort();
    await work;
    expect(outstanding(v)).toEqual([]);
    expect(await leaks()).not.toEqual([]);
    v = await openAs(ann);
    await seal();
    expect(fieldLock.value).toBeNull();
    expect(await leaks()).toEqual([]);
  });
});

describe('values of others', () => {
  it('two people who edit sealed fields of one record keep both', async () => {
    await setUp('full');
    await start();
    await seal();
    const bobs = await openAs(bob);
    await unlocked(bobs);
    await Promise.all([
      editPage(v, 'sam', (e) => e.field('passportNumber', '999111000')),
      editPage(bobs, 'sam', (e) => e.field('nationalId', 'NI-31337')),
    ]);
    await w.clock.advance(5 * MINUTE);
    await v.feed.poll();
    expect(await read('sam', 'passportNumber')).toEqual({ state: 'value', v: '999111000' });
    expect(await read('sam', 'nationalId')).toEqual({ state: 'value', v: 'NI-31337' });
    expect(await leaks(v, ['999111000', 'NI-31337'])).toEqual([]);
  });

  it('a partial editor cannot write a sensitive value, and none is left from before', async () => {
    await setUp('partial-edit');
    const partial = await w.open(bob, { ...ref, role: 'partial' });
    await editPage(partial, 'sam', (e) => e.field('passportNumber', '222333444'));
    await w.clock.advance(5 * MINUTE);
    await v.feed.poll();
    await start();
    await inTime(reconcileManifests(v));
    await seal();
    await partial.feed.poll();
    expect(partial.model.locked.value).toBe(true);
    // Not even while somebody else in this browser has the key.
    fieldLock.value = null;
    expect(await read('sam', 'passportNumber', partial)).toEqual({ state: 'locked' });
    await expect(
      editPage(partial, 'sam', (e) => e.field('passportNumber', '555666777')),
    ).rejects.toBeInstanceOf(LockedFields);
    await editPage(partial, 'sam', (e) => e.field('relationship', 'Brother'));
    await w.clock.advance(5 * MINUTE);
    await v.feed.poll();
    expect(stored('sam', 'relationship').v).toBe('Brother');
    expect(await leaks(v, [...SECRETS, '222333444', '555666777'])).toEqual([]);
    await expect(inTime(unlock(partial, { passphrase }, stopping.signal))).rejects.toThrow(
      'there are no locked fields',
    );
  });

  it('seals a record that comes later, and deletes its versions from before', async () => {
    await setUp('partial-edit');
    const partial = await w.open(bob, { ...ref, role: 'partial' });
    await start();
    await seal();
    // The app of the partial member has not heard of it yet.
    expect(partial.model.locked.value).toBe(false);
    await editPage(partial, 'home', (e) => e.field('policyNumber', 'ZZ-1234567'));
    await editPage(partial, 'home', (e) => e.notes('Changed later'));
    await w.clock.advance(5 * MINUTE);
    await v.feed.poll();
    expect(outstanding(v).map(({ id }) => id)).toEqual([page('home').recordId]);
    await seal();
    expect(await leaks(v, ['ZZ-1234567'])).toEqual([]);
    expect(await read('home', 'policyNumber')).toEqual({ state: 'value', v: 'ZZ-1234567' });
  });

  it.each(['off', 'another key'])(
    'opens no sealed value that somebody has put into another record: %s',
    async (how) => {
      await setUp('partial-edit');
      await start();
      await seal();
      const [home, plain] = [page('home').recordId, page('plain').recordId];
      w.google.grant(bob, [home, plain]);
      const copied = recordOf('home');
      expect(copied.fields['policyNumber']).toMatchObject({ v: null });
      const url = `https://www.googleapis.com/upload/drive/v3/files/${plain}?uploadType=media`;
      const headers = { 'Content-Type': 'application/vnd.deedbox.page+json' };
      const body = JSON.stringify(copied);
      const sent = await w.google.fetchFor(bob, ['drive'])(url, { method: 'PATCH', headers, body });
      expect(sent.ok).toBe(true);
      await v.feed.poll();

      if (how === 'off') await turnOff(v);
      else {
        const secrets = { passphrase: other, code: await newCode() };
        await inTime(changeKey(v, { passphrase }, secrets, stopping.signal));
      }
      await seal();
      const text = new TextDecoder().decode(w.google.files.get(plain)?.content);
      expect((JSON.parse(text) as PageDoc).fields['policyNumber']).toEqual(
        copied.fields['policyNumber'],
      );
      expect(outstanding(v)).toEqual([]);
      expect(await read('home', 'policyNumber')).toEqual({ state: 'value', v: 'HM-7731902' });
    },
  );

  it('goes on when somebody has put in what cannot be sealed or opened', async () => {
    await setUp();
    await start();
    const forged = { k: 'none', n: 'AAAA', c: 'AAAA' };
    await v.docs.edit({ fileId: page('alarm').recordId }, (e) => {
      e.adopt(['fields', 'code'], {
        v: null,
        sensitive: true,
        e: forged,
        t: '2027-02-01',
        by: 'x',
      });
      e.adopt(['fields', 'pin'], { v: '1', sensitive: true, t: 'zzz', by: 'x' });
    });
    // As if it had been sealed with the key before.
    const previous = { none: { iv: 'AAAA', wrapped: 'AAAA', retiredAt: '' } };
    const config = { ...locksOf(v.model.vault.value), previous };
    await v.docs.edit(lockDoc(), (e) => e.set(['locks'], config as unknown as Json));
    await seal();
    expect(await leaks()).toEqual([]);
    expect(await read('alarm', 'code')).toEqual({ state: 'locked' });
    const before = w.google.requests.filter(({ method }) => method !== 'GET').length;
    await seal();
    expect(w.google.requests.filter(({ method }) => method !== 'GET')).toHaveLength(before);
  });

  it('seals nothing before Drive knows which files have to be finished', async () => {
    await setUp();
    let isCut = false;
    const cut = (r: Request) => {
      if (isCut && r.method !== 'GET') throw new TypeError('fetch failed');
    };
    v = await openAs(ann, { before: cut });
    await start();
    isCut = true;
    await expect(seal()).rejects.toMatchObject({ kind: 'offline' });
    expect(outstanding(v)).not.toEqual([]);
    isCut = false;
    await seal();
    expect(await leaks()).toEqual([]);
  });
});

describe('what cannot be undone', () => {
  const markOf = (id: string) => vaultDoc().sealing?.[id];
  /** As a device writes that has not heard of the lock. */
  const plainly = (id: string, key: string, value: string, at = v) =>
    at.docs.edit({ fileId: page(id, at).recordId }, (e) =>
      e.set(['fields', key], value, { sensitive: true }),
    );

  it('deletes old versions only when what others were saving has arrived', async () => {
    await setUp('partial-edit');
    const partial = await w.open(bob, { ...ref, role: 'partial' });
    const early: string[] = [];
    let count = 0;
    v = await openAs(ann, {
      before({ method, url }) {
        if (method !== 'DELETE' || !url.includes('/revisions/')) return;
        count += 1;
        const [, id = ''] = /files\/([^/]+)\/revisions/.exec(url) ?? [];
        const markedAt = Date.parse(markOf(id)?.v ?? '');
        if (!(w.clock.now() - markedAt >= 2 * MINUTE)) early.push(id);
      },
    });
    await start();
    const work = seal();
    await vi.waitFor(() => expect(stored('home', 'policyNumber').e).toBeDefined(), 20_000);
    await editPage(partial, 'home', (e) => e.field('policyNumber', 'LATE-424242'));
    await editPage(partial, 'home', (e) => e.notes('Changed later'));
    await work;
    await v.feed.poll();
    await seal();
    expect(count).toBeGreaterThan(0);
    expect(early).toEqual([]);
    expect(await leaks(v, [...SECRETS, 'LATE-424242'])).toEqual([]);
  });

  it('keeps what somebody writes just before a value is sealed', async () => {
    await setUp();
    await start();
    await seal();
    // The clock of a device was wrong, so that the sealed value would come after the newer one.
    await v.docs.edit({ fileId: page('sam').recordId }, (e) =>
      e.adopt(['fields', 'passportNumber'], {
        v: '533380006',
        sensitive: true,
        t: '2099-01-01T00:00:00.000Z',
        by: 'zzz',
      }),
    );
    let isWritten = false;
    const flush = v.docs.flush.bind(v.docs);
    vi.spyOn(v.docs, 'flush').mockImplementationOnce(async () => {
      isWritten = true;
      await plainly('sam', 'passportNumber', '999111000');
      await flush();
    });
    await seal();
    expect(isWritten).toBe(true);
    await seal();
    expect(await read('sam', 'passportNumber')).toEqual({ state: 'value', v: '999111000' });
    expect(await leaks(v, ['999111000'])).toEqual([]);
  });

  it('makes the saved summary again only when every record is sealed', async () => {
    await setUp();
    await inTime(saveSummary(v, { sensitive: true }));
    await start();
    const { recordId } = page('home');
    const summaryId = savedSummary(v)?.id ?? '';
    const work = sealVault(v, stopping.signal);
    await vi.waitFor(() => expect(outstanding(v)).toEqual([]), 20_000);
    await plainly('home', 'policyNumber', 'LATE-424242');
    await inTime(work);
    expect(Object.keys(uncleaned(v)).toSorted()).toEqual([recordId, summaryId].toSorted());
    await seal();
    expect(uncleaned(v)).toEqual({});
    expect(await leaks(v, [...SECRETS, 'LATE-424242'])).toEqual([]);
  });

  it('takes a second summary away', async () => {
    await setUp();
    await inTime(saveSummary(v, { sensitive: true }));
    const first = savedSummary(v)?.id ?? '';
    const content = w.google.files.get(first)?.content ?? new Uint8Array();
    const { appProperties, name, mimeType } = w.google.files.get(first) ?? {};
    await w.clock.advance(MINUTE);
    const boundary = 'part';
    const metadata = JSON.stringify({ name, mimeType, appProperties, parents: [v.id] });
    const made = await w.google.fetchFor(ann, ['drive'])(
      'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id',
      {
        method: 'POST',
        headers: { 'Content-Type': `multipart/related; boundary=${boundary}` },
        body: new Blob([
          `--${boundary}\r\nContent-Type: application/json\r\n\r\n${metadata}\r\n`,
          `--${boundary}\r\nContent-Type: application/pdf\r\n\r\n`,
          new Uint8Array(content),
          `\r\n--${boundary}--`,
        ]),
      },
    );
    const { id: second } = (await made.json()) as { id: string };
    await v.feed.poll();
    expect(savedSummary(v)?.id).toBe(first);
    await start();
    await seal();
    expect(w.google.files.get(second)?.trashed).toBe(true);
    expect(w.google.files.get(first)?.trashed).toBe(false);
    expect(uncleaned(v)).toEqual({});
  });

  it('uses a new key only once Google Drive has kept it', async () => {
    await setUp('full');
    const bobs = await openAs(bob);
    const theirs = await newLocks(
      { passphrase: other, code: await newCode() },
      null,
      '2027-01-01T00:00:00.000Z',
    );
    let end: unknown = null;
    const turning = turnOn(v, { passphrase, code }, stopping.signal);
    turning.then(
      () => (end = 'on'),
      (error: unknown) => (end = error),
    );
    await vi.waitFor(() => expect(locksOf(vaultDoc())).not.toBeNull(), 20_000);
    // More than enough to open the key, if nobody waited for Drive.
    await openKeys(locksOf(vaultDoc()) as LocksConfig, { passphrase });
    await settle(20);
    expect([end, fieldLock.value]).toEqual([null, null]);
    // It had read the file before, and writes it now.
    await bobs.docs.edit({ fileId: lockDoc(bobs).fileId }, (e) =>
      e.adopt(['locks'], { v: theirs, t: '2099-01-01T00:00:00.000Z', by: bobs.me }),
    );
    await expect(inTime(turning)).rejects.toMatchObject({ problem: 'overtaken' });
    expect(fieldLock.value).toBeNull();
    expect(stored('sam', 'passportNumber').v).toBe('533380006');
  });

  it('leaves the mark that another device has set meanwhile', async () => {
    await setUp('full');
    await start();
    await seal();
    const { fileId } = lockDoc();
    const [sam, home] = [page('sam').recordId, page('home').recordId];
    const mark = async (at: OpenVault, id: string) => {
      const since = new Date(w.clock.now()).toISOString();
      await at.docs.edit({ fileId }, (e) => e.set(['sealing', id], since));
      await at.docs.flush();
      return since;
    };
    const bobs = await openAs(bob);
    await mark(v, sam);
    await w.clock.advance(MINUTE);
    await mark(v, home);
    const work = sealVault(v, stopping.signal);
    await w.clock.advance(80_000);
    const since = await mark(bobs, sam);
    await inTime(work);
    await w.clock.advance(5 * MINUTE);
    expect(
      Object.entries(live(vaultDoc().sealing ?? {})).map(([id, { v: at }]) => [id, at]),
    ).toEqual([[sam, since]]);
    await v.feed.poll();
    await seal();
    expect(live(vaultDoc().sealing ?? {})).toEqual({});
  });
});

describe('another key', () => {
  it('shuts out somebody who has left, also when it breaks off in between', async () => {
    await setUp('full');
    await start();
    await seal();
    const bobs = await openAs(bob);
    await unlocked(bobs);
    const bobsLock = fieldLock.value;
    await w.clock.advance(5 * MINUTE);
    v = await openAs(ann);
    await unlocked();
    expect(isKnownOutside(v)).toBe(false);
    await dropMember(v, bob.permissionId);
    expect(isKnownOutside(v)).toBe(true);

    const oldKid = locksOf(vaultDoc())?.kid ?? '';
    const secrets = { passphrase: other, code: await newCode() };
    await inTime(changeKey(v, { passphrase }, secrets, stopping.signal));
    expect(isKnownOutside(v)).toBe(false);
    const breaking = new AbortController();
    const work = sealVault(v, breaking.signal).catch(() => {});
    await settle(3);
    breaking.abort();
    await work;

    v = await openAs(ann);
    await expect(unlocked(v)).rejects.toMatchObject({ problem: 'wrong' });
    await unlocked(v, { passphrase: other });
    await seal();
    const kid = locksOf(vaultDoc())?.kid ?? '';
    expect(kid).not.toBe(oldKid);
    const versions = await versionsOf(ann, page('sam').recordId);
    expect(versions).toHaveLength(1);
    const sealedBefore = [...w.google.files.values()].filter(
      ({ content, name, space }) =>
        name !== 'vault.json' &&
        space === 'drive' &&
        new TextDecoder().decode(content).includes(`"k":"${oldKid}"`),
    );
    expect(sealedBefore).toEqual([]);
    expect(await read('sam', 'passportNumber')).toEqual({ state: 'value', v: '533380006' });
    const { e } = stored('sam', 'passportNumber');
    await expect(bobsLock?.open('sam', 'passportNumber', e as never)).rejects.toMatchObject({
      name: 'LocksError',
    });

    // From a device that was offline all this time.
    fieldLock.value = bobsLock;
    const late = await sealValue('sam', 'passportNumber', '777888999');
    await unlocked(v, { passphrase: other });
    await v.docs.edit({ fileId: page('sam').recordId }, (editor) =>
      editor.set(['fields', 'passportNumber'], null, { sensitive: true, e: late }),
    );
    expect(await read('sam', 'passportNumber')).toEqual({ state: 'value', v: '777888999' });
    await seal();
    expect(stored('sam', 'passportNumber').e?.k).toBe(kid);
    expect(await read('sam', 'passportNumber')).toEqual({ state: 'value', v: '777888999' });
    expect(await versionsOf(ann, page('sam').recordId)).toHaveLength(1);
  });

  it('is not made when somebody else has changed something meanwhile', async () => {
    await setUp('full');
    await start();
    const bobs = await openAs(bob);
    await inTime(changePassphrase(bobs, { passphrase }, other, stopping.signal));
    // Bob's passphrase counts, although Ann's device has not heard of it.
    const secrets = { passphrase, code: await newCode() };
    await expect(
      inTime(changeKey(v, { passphrase }, secrets, stopping.signal)),
    ).rejects.toMatchObject({ problem: 'wrong' });
    await unlocked(v, { passphrase: other });
    await unlocked(v, { code });
  });
});

it('two people who change the passphrase at once hear whose counts', async () => {
  await setUp('full');
  await start();
  const bobs = await openAs(bob);
  const mine = 'copper kettle on the north shelf';
  const ends = await inTime(
    Promise.allSettled([
      changePassphrase(v, { passphrase }, mine, stopping.signal),
      changePassphrase(bobs, { passphrase }, other, stopping.signal),
    ]),
  );
  expect(ends.map(({ status }) => status).toSorted()).toEqual(['fulfilled', 'rejected']);
  expect(ends.find(({ status }) => status === 'rejected')).toMatchObject({
    reason: { problem: 'overtaken' },
  });
  await v.feed.poll();
  await unlocked(v, { passphrase: ends[0]?.status === 'fulfilled' ? mine : other });
  // Two changes of one person are no conflict.
  const written = Promise.withResolvers<void>();
  const change = (next: string, onWritten?: () => void) =>
    changePassphrase(v, { code }, next, stopping.signal, onWritten);
  const first = change('first of two new passphrases', written.resolve);
  await written.promise;
  await inTime(Promise.all([first, change(mine)]));
  await unlocked(v, { passphrase: mine });
});

describe('turning locked fields off', () => {
  it('puts everything back, and turning them on again needs nothing new', async () => {
    await setUp();
    await start();
    await seal();
    await turnOff(v);
    expect(v.model.locked.value).toBe(false);
    await seal();
    expect(stored('sam', 'passportNumber')).toMatchObject({ v: '533380006', sensitive: true });
    expect(JSON.stringify(recordOf('water').accountNumbers)).toContain('CW-90210');
    expect(outstanding(v)).toEqual([]);
    const [suggested] = extractionOf(v, inboxId())?.doc.suggestion?.v?.fields ?? [];
    expect(suggested).toMatchObject({ value: 'AV-5550123', quote: 'No. AV-5550123' });

    // What a device sends that was offline can still be read and is put back too.
    const late = await sealValue('water', numberKey('a1'), 'CW-11111');
    await v.docs.edit({ fileId: page('water').recordId }, (e) =>
      e.set(['accountNumbers', 'a1'], null, { sensitive: true, e: late }),
    );
    fieldLock.value = null;
    await seal();
    expect(outstanding(v)).toHaveLength(1);
    await unlocked(v, { code });
    await seal();
    expect(recordOf('water').accountNumbers['a1']?.v).toBe('CW-11111');

    await inTime(turnOnAgain(v, stopping.signal));
    await seal();
    expect(await leaks(v, [...SECRETS, 'CW-11111'])).toEqual([]);
    expect(locksOf(vaultDoc())?.previous).toBeUndefined();
  });

  it.each(['with the old key', 'without it'])(
    'setting them up anew %s decides about what was in the trash',
    async (how) => {
      const isKept = how === 'with the old key';
      await setUp();
      await start();
      await seal();
      await trashPage(v, 'alarm');
      await turnOff(v);
      await seal();
      expect(outstanding(v)).toEqual([]);
      const secrets = { passphrase: other, code: await newCode() };
      const anew = (old: Secret | 'lost' | null) =>
        inTime(turnOn(v, secrets, stopping.signal, undefined, old));
      await expect(anew(null)).rejects.toMatchObject({ problem: 'overtaken' });
      await expect(anew({ passphrase: other })).rejects.toMatchObject({ problem: 'wrong' });
      await anew(isKept ? { code } : 'lost');
      await restorePage(v, 'alarm');
      await seal();
      expect(await read('alarm', 'code')).toEqual(
        isKept ? { state: 'value', v: 'heron-4711' } : { state: 'locked' },
      );
      expect(stored('alarm', 'code').e?.k === fieldLock.value?.kid).toBe(isKept);
      expect(await leaks()).toEqual([]);
    },
  );

  it('seals nothing again before Drive has kept that they are on', async () => {
    await setUp('full');
    await start();
    await seal();
    await turnOff(v);
    await seal();
    const bobs = await openAs(bob);
    await unlocked(v);
    const lock = fieldLock.value;
    const theirs = { passphrase: other, code: await newCode() };
    const setting = await newLocks(theirs, null, '2027-01-01T00:00:00.000Z');
    let end: unknown = null;
    const turning = turnOnAgain(v, stopping.signal);
    turning.then(
      () => (end = 'on'),
      (error: unknown) => (end = error),
    );
    await vi.waitFor(() => expect(locksOf(vaultDoc())?.off).toBeUndefined(), 20_000);
    await settle(20);
    expect([end, fieldLock.value]).toEqual([null, null]);
    // Another tab of this browser does not take the key for confirmed either.
    const unlocking = unlock(v, { passphrase }, stopping.signal);
    await openKeys(locksOf(vaultDoc()) as LocksConfig, { passphrase });
    await settle(20);
    expect(fieldLock.value).toBeNull();
    await bobs.docs.edit({ fileId: lockDoc(bobs).fileId }, (e) =>
      e.adopt(['locks'], { v: setting, t: '2099-01-01T00:00:00.000Z', by: bobs.me }),
    );
    const ends = await inTime(Promise.allSettled([turning, unlocking]));
    expect(ends).toMatchObject(
      [1, 2].map(() => ({ status: 'rejected', reason: { problem: 'overtaken' } })),
    );
    expect(lock).not.toBeNull();
    expect(fieldLock.value).toBeNull();
    expect(stored('sam', 'passportNumber').v).toBe('533380006');
  });

  it('needs the key', async () => {
    await setUp();
    await start();
    fieldLock.value = null;
    await expect(turnOff(v)).rejects.toMatchObject({ problem: 'wrong' });
    expect(v.model.locked.value).toBe(true);
  });
});

it('refuses a household whose keys are not what Deedbox writes', async () => {
  await setUp();
  await start();
  const config = locksOf(v.model.vault.value);
  const weak = { ...config, pass: { ...config?.pass, iter: 1 } } as LocksConfig;
  await v.docs.edit(lockDoc(), (e) => e.set(['locks'], weak as unknown as Json));
  await expect(unlocked()).rejects.toMatchObject({ problem: 'damaged' });
});
