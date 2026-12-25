import type { FakeUser } from '@deedbox/fake-google';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { DeviceOptions } from '../../test/device.ts';
import { testFieldLock } from '../../test/fieldLock.ts';
import { seedVault } from '../../test/seed.ts';
import type { VaultSpec } from '../../test/seed.ts';
import { world } from '../../test/world.ts';
import type { World } from '../../test/world.ts';
import { fakeProvider, reading } from '../ai/testing/fakeProvider.ts';
import { activeProvider, AiError } from '../ai/types.ts';
import { untilAborted } from '../core/reusable.ts';
import { deferred, settle } from '../core/testing.ts';
import { GoogleError } from '../google/http.ts';
import type { ReadDocument } from '../pipeline/types.ts';
import { DocumentError } from '../preview/problem.ts';
import { embedder } from '../suggest/embed.ts';
import { sharedWords } from '../suggest/embed.testing.ts';
import { fieldLock } from '../vault/fieldLock.ts';
import { createVault } from '../vault/open.ts';
import type { OpenVault, VaultRef } from '../vault/open.ts';
import { linkFile, trashFile, uploadTo } from '../vault/ops/files.ts';
import { accept } from './accept.ts';
import { editExtraction, extractionOf, stateOf, turnSuggestions } from './extraction.ts';
import { buildPlan, clearDecision, LEFT_OUT, openField } from './plan.ts';
import { readAgain, readInbox } from './read.ts';
import { replaceScan } from './replace.ts';
import { decision, field } from './testing.ts';

// Each test makes a household through the app and has its documents read and filed, which takes long
// on a busy machine.
vi.setConfig({ testTimeout: 60_000 });

const MINUTE = 60_000;
const never = new AbortController().signal;

const POLICY = [
  'Aviva Vehicle insurance policy schedule',
  'Policy number AV-7731902',
  'Vehicle identification number 1HGCM82633A004352',
  'Renewal date: 11 March 2028',
].join('\n');

let w: World;
let sam: FakeUser;
let ref: VaultRef;
let v: OpenVault;

async function start(
  inbox: VaultSpec['inbox'],
  o: Partial<DeviceOptions> = {},
  pages: VaultSpec['pages'] = [],
): Promise<void> {
  w = world();
  sam = w.person('sam');
  ref = await seedVault(w.google, sam, { name: 'Rivers', inbox: inbox ?? [], pages });
  v = await w.open(sam, ref, o);
}

beforeEach(() => {
  embedder.value = sharedWords();
});
afterEach(() => {
  embedder.value = null;
  activeProvider.value = null;
  fieldLock.value = null;
  vi.restoreAllMocks();
});

const idOf = (name: string) =>
  [...v.model.files.value.values()].find(({ item }) => item.name === name)?.id ?? '';
const docOf = (name: string, at = v) => extractionOf(at, idOf(name))?.doc;
const says =
  (text: string): ReadDocument =>
  async () => ({ pages: [{ n: 1, text, from: 'text' }], truncated: false });
const read = (readDocument = says(POLICY), at = v) => readInbox(at, never, { readDocument });

it('stores a suggestion for each file that waits, and writes nothing when run again', async () => {
  await start([{ name: 'scan-1.pdf' }, { name: 'scan-2.pdf' }, { name: 'scan-3.pdf' }]);
  const reads = { open: 0, most: 0 };
  await read(async (...args) => {
    reads.most = Math.max(reads.most, (reads.open += 1));
    // The last one has no other to wait for.
    for (let i = 0; i < 50 && reads.open < 2; i += 1) await settle(1);
    await settle(5);
    reads.open -= 1;
    return says(POLICY)(...args);
  });
  expect(reads.most).toBe(2);
  expect(docOf('scan-1.pdf')).toMatchObject({
    fileId: idOf('scan-1.pdf'),
    status: { v: 'ready' },
    suggestion: {
      v: {
        docType: 'insurance.policy',
        pageType: 'insurance.vehicle',
        reminders: [{ ruleId: 'renewal', due: '2028-03-11' }],
      },
    },
  });
  await v.docs.flush();
  expect(w.tree('Rivers/_system/inbox').slice(1)).toEqual(
    ['scan-1.pdf', 'scan-2.pdf', 'scan-3.pdf']
      .map((name) => `Rivers/_system/inbox/${idOf(name)}.json`)
      .toSorted(),
  );
  const edit = vi.spyOn(v.docs, 'edit');
  await read(() => Promise.reject(new Error('nothing is left to read')));
  expect(edit).not.toHaveBeenCalled();
});

describe('with an AI service', () => {
  it('adds what it reads, and the reminder that its dates call for', async () => {
    await start([{ name: 'scan.pdf' }]);
    const text = 'Harbour Mutual\nCar insurance policy\nCover ends on 11 March 2028';
    activeProvider.value = fakeProvider([
      reading({
        typeId: 'insurance.vehicle',
        documentTypeId: 'insurance.policy',
        title: 'Car insurance 2027',
        summary: 'Cover for the car.',
        fields: [
          { key: 'renewalDate', value: '2028-03-11', page: 1, quote: '11 March 2028' },
          { key: 'insurer', value: 'Harbour Mutual', page: 1, quote: 'Harbour Mutual' },
        ],
        reminders: [{ title: 'Cover ends', date: '2028-03-11', page: 1 }],
      }),
    ]);
    await read(says(text));
    const s = docOf('scan.pdf')?.suggestion?.v;
    expect(s).toMatchObject({ tier: 'model', title: 'Car insurance 2027' });
    expect(s?.fields.map(({ key, page }) => [key, page])).toEqual(
      expect.arrayContaining([
        ['renewalDate', 1],
        ['insurer', 1],
      ]),
    );
    expect(s?.reminders).toEqual([
      { ruleId: 'renewal', title: 'Policy renewal', due: '2028-03-11' },
    ]);
  });

  it('keeps what this device found when the service fails', async () => {
    await start([{ name: 'scan.pdf' }]);
    activeProvider.value = fakeProvider([new AiError('rate')]);
    await read();
    expect(docOf('scan.pdf')).toMatchObject({
      status: { v: 'ready' },
      error: { v: 'ai:rate' },
      suggestion: { v: { tier: 'local', docType: 'insurance.policy' } },
    });
    activeProvider.value = null;
    await readAgain(v, idOf('scan.pdf'));
    await read();
    expect(docOf('scan.pdf')?.error?.v).toBeNull();
  });
});

describe('a file that cannot be read', () => {
  it('says why, and takes its name for a suggestion', async () => {
    await start([{ name: 'car-insurance-policy.pdf' }]);
    await read(() => Promise.reject(new DocumentError('password')));
    expect(docOf('car-insurance-policy.pdf')).toMatchObject({
      status: { v: 'failed' },
      error: { v: 'password' },
      suggestion: { v: { docType: 'insurance.policy' } },
    });
    const again = vi.fn(says(POLICY));
    await read(again);
    expect(again).not.toHaveBeenCalled();
    await readAgain(v, idOf('car-insurance-policy.pdf'));
    expect(stateOf(v, extractionOf(v, idOf('car-insurance-policy.pdf')))).toBe('waiting');
    await read(again);
    expect(docOf('car-insurance-policy.pdf')?.status?.v).toBe('ready');
  });

  it('does not hold up the others', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    await start([{ name: 'odd.pdf' }, { name: 'good.pdf' }]);
    const odd = await v.app.drive.content(idOf('odd.pdf')).then((r) => r.text());
    await read(async (file, ...rest) => {
      if ((await file.text()) === odd) throw new TypeError('a reader tripped');
      return says(POLICY)(file, ...rest);
    });
    expect(docOf('odd.pdf')?.status?.v).toBe('failed');
    expect(docOf('good.pdf')?.status?.v).toBe('ready');
  });

  it('is left when somebody deletes it meanwhile', async () => {
    await start([{ name: 'scan.pdf' }]);
    const id = idOf('scan.pdf');
    await read(async () => {
      await trashFile(v, id);
      throw new GoogleError('no-access', 404, 'file not found');
    });
    expect(v.model.items('extraction')).toEqual([]);
  });

  it('waits for the connection', async () => {
    await start([{ name: 'scan.pdf' }]);
    await read(() => Promise.reject(new GoogleError('offline', 0, 'network')));
    expect(stateOf(v, extractionOf(v, idOf('scan.pdf')))).toBe('waiting');
    await read();
    expect(docOf('scan.pdf')?.status?.v).toBe('ready');
  });
});

describe('a file that changes while it is read', () => {
  /** Reads whatever the file holds, once `go` is called. */
  function slowReader() {
    const { promise, resolve } = deferred();
    const texts: string[] = [];
    const readDocument: ReadDocument = async (file) => {
      const text = await file.text();
      texts.push(text);
      await promise;
      return { pages: [{ n: 1, text, from: 'text' }], truncated: false };
    };
    return { go: () => resolve(), readDocument, texts };
  }
  const file = () => {
    const found = v.model.files.value.get(idOf('scan.pdf'));
    if (!found) throw new Error('no file');
    return found;
  };
  const newScan = new File([POLICY], 'scan.pdf', { type: 'application/pdf' });

  it('is read again when somebody puts another scan in its place', async () => {
    await start([{ name: 'scan.pdf', content: 'old scan' }]);
    const reader = slowReader();
    const first = read(reader.readDocument);
    await expect.poll(() => reader.texts).toHaveLength(1);
    await replaceScan(v, file(), newScan, () => {});
    reader.go();
    await first;
    expect(stateOf(v, extractionOf(v, idOf('scan.pdf')))).toBe('waiting');
    await read(reader.readDocument);
    expect(reader.texts).toEqual(['old scan', POLICY]);
    expect(docOf('scan.pdf')).toMatchObject({
      status: { v: 'ready' },
      suggestion: { v: { docType: 'insurance.policy' } },
    });
  });

  it('is read again when another device or program has changed it', async () => {
    await start([{ name: 'scan.pdf', content: 'old scan' }]);
    const other = await w.open(sam, ref);
    const reader = slowReader();
    const first = read(reader.readDocument);
    await expect.poll(() => reader.texts).toHaveLength(1);
    await v.docs.flush();
    await other.app.drive.replaceText(idOf('scan.pdf'), POLICY, 'application/pdf');
    reader.go();
    await first;
    expect(docOf('scan.pdf')?.suggestion).toBeUndefined();
    await read(reader.readDocument);
    expect(reader.texts).toEqual(['old scan', POLICY]);
    expect(docOf('scan.pdf')?.status?.v).toBe('ready');
  });

  it('gets no second suggestion when it is filed by hand meanwhile', async () => {
    await start([{ name: 'scan.pdf' }]);
    const reader = slowReader();
    const first = read(reader.readDocument);
    await expect.poll(() => reader.texts).toHaveLength(1);
    const place = { create: { type: 'insurance.vehicle', title: 'Car' } };
    await accept(v, idOf('scan.pdf'), decision({ place }));
    reader.go();
    await first;
    expect(v.model.items('extraction')).toEqual([]);
    expect(w.tree('Rivers/_system/inbox')).toHaveLength(1);
  });
});

describe('a file that Drive does not hand out', () => {
  const refuse = (names: string[]) => {
    const { drive } = v.app;
    const content = drive.content.bind(drive);
    const refused = new Set(names.map(idOf));
    return vi.spyOn(drive, 'content').mockImplementation(async (id, ...rest) => {
      if (refused.has(id)) throw new GoogleError('policy', 403, 'cannotDownloadAbusiveFile');
      return content(id, ...rest);
    });
  };

  it('says so once, and does not hold up the others', async () => {
    const names = ['a.pdf', 'b.pdf', 'c.pdf'];
    await start(names.map((name) => ({ name })));
    const content = refuse(['a.pdf', 'b.pdf']);
    await read();
    for (const name of ['a.pdf', 'b.pdf']) {
      expect(docOf(name)).toMatchObject({ status: { v: 'failed' }, error: { v: 'refused' } });
    }
    expect(docOf('c.pdf')?.status?.v).toBe('ready');
    content.mockClear();
    const edit = vi.spyOn(v.docs, 'edit');
    await read();
    // The suggestions themselves may still be on their way to Drive, which reads them first.
    const fetched = new Set(content.mock.calls.map(([id]) => id));
    expect(names.filter((name) => fetched.has(idOf(name)))).toEqual([]);
    expect(edit).not.toHaveBeenCalled();
  });
});

it('gives up on a file that ended the browser three times, until somebody asks', async () => {
  await start([{ name: 'scan.pdf' }, { name: 'good.pdf' }], { name: 'laptop' });
  const scan = await v.app.drive.content(idOf('scan.pdf')).then((r) => r.text());
  const seen: string[] = [];
  const crash: ReadDocument = async (file, ...rest) => {
    const text = await file.text();
    if (text !== scan) return says(POLICY)(file, ...rest);
    seen.push(text);
    return new Promise(() => {});
  };
  for (let n = 1; n <= 3; n += 1) {
    void read(crash);
    await expect.poll(() => seen).toHaveLength(n);
    await v.docs.flush();
    v.feed.stop();
    v = await w.open(sam, ref, { name: 'laptop' });
  }
  await read(crash);
  expect(seen).toHaveLength(3);
  expect(docOf('scan.pdf')).toMatchObject({
    status: { v: 'failed' },
    error: { v: 'interrupted' },
  });
  await readAgain(v, idOf('scan.pdf'));
  await read();
  expect(docOf('scan.pdf')?.status?.v).toBe('ready');
});

it('does not count that somebody closed the household meanwhile', async () => {
  await start([{ name: 'scan.pdf' }], { name: 'laptop' });
  for (let n = 1; n <= 4; n += 1) {
    const forEver = new Promise<never>(() => {});
    const reader = vi.fn<ReadDocument>((_file, _mime, o) => untilAborted(forEver, o.signal));
    const closing = new AbortController();
    const ended = readInbox(v, closing.signal, { readDocument: reader }).catch(() => {});
    await expect.poll(() => reader.mock.calls).toHaveLength(1);
    closing.abort();
    await ended;
  }
  await read();
  expect(docOf('scan.pdf')?.status?.v).toBe('ready');
});

it('keeps the documents of Passwords and Family summaries from the AI service', async () => {
  const page = (id: string, type: string) => ({
    id,
    type,
    title: id,
    files: [{ name: `${id}.txt` }],
  });
  const pages = [page('safe', 'passwords.code'), page('car', 'insurance.vehicle')];
  await start([], {}, pages);
  await linkFile(v, idOf('car.txt'), 'safe');
  const summary = new File(['Alarm code 4711'], 'summary.txt', { type: 'text/plain' });
  await uploadTo(v, { to: 'inbox' }, summary, { source: 'summary' });
  const ai = fakeProvider([]);
  activeProvider.value = ai;
  for (const name of ['safe.txt', 'car.txt']) await readAgain(v, idOf(name));
  await read();
  expect(docOf('safe.txt')).toMatchObject({
    status: { v: 'ready' },
    suggestion: { v: { tier: 'local' } },
  });
  expect(docOf('car.txt')?.status?.v).toBe('ready');
  expect(docOf('summary.txt')?.status?.v).toBe('ready');
  expect(ai.requests).toEqual([]);
});

describe('two devices', () => {
  it('do not read the same file, unless one of them gave up', async () => {
    await start([{ name: 'scan.pdf' }]);
    const request = vi.fn(async () => {});
    const other = await w.open(sam, ref);
    Object.assign(other.app, { jobs: { peek: () => ({ request }) } });
    const stuck = deferred<never>();
    void read(() => stuck.promise);
    await expect.poll(() => docOf('scan.pdf')?.status?.v).toBe('reading');
    await v.docs.flush();
    v.feed.stop();

    const second = vi.fn(says(POLICY));
    await read(second, other);
    expect(second).not.toHaveBeenCalled();
    expect(stateOf(other, extractionOf(other, idOf('scan.pdf')))).toBe('reading');
    await w.clock.advance(11 * MINUTE);
    expect(request).toHaveBeenCalledExactlyOnceWith('inbox-read');
    await read(second, other);
    expect(docOf('scan.pdf', other)?.status?.v).toBe('ready');
    expect(other.model.items('extraction')).toHaveLength(1);
  });

  it('do not take the claim of a closed tab for one of another device', async () => {
    await start([{ name: 'scan.pdf' }], { name: 'laptop' });
    const closing = new AbortController();
    const reader = readInbox(v, closing.signal, {
      readDocument: (_, __, { signal }) =>
        new Promise((_resolve, reject) => {
          signal.addEventListener('abort', () => reject(signal.reason as Error));
        }),
    });
    await expect.poll(() => docOf('scan.pdf')?.status?.v).toBe('reading');
    await v.docs.flush();
    closing.abort();
    await expect(reader).rejects.toMatchObject({ name: 'AbortError' });
    v = await w.open(sam, ref, { name: 'laptop' });
    await read();
    expect(docOf('scan.pdf')?.status?.v).toBe('ready');
  });

  it('agree on the oldest when both have made a document', async () => {
    await start([{ name: 'scan.pdf' }]);
    const other = await w.open(sam, ref);
    const id = idOf('scan.pdf');
    await editExtraction(v, id, (e) => e.set(['status'], 'ready'));
    await w.clock.advance(1000);
    await editExtraction(other, id, (e) => e.set(['status'], 'failed'));
    await Promise.all([v.docs.flush(), other.docs.flush()]);
    await Promise.all([v.feed.rebuild(), other.feed.rebuild()]);
    expect(v.model.items('extraction')).toHaveLength(2);
    expect(extractionOf(v, id)?.id).toBe(extractionOf(other, id)?.id);
    expect(docOf('scan.pdf', other)?.status?.v).toBe('ready');
  });
});

it('reads only what somebody asks for while suggestions are off', async () => {
  await start([{ name: 'scan.pdf' }, { name: 'other.pdf' }]);
  await turnSuggestions(v.app, false);
  await read();
  expect(v.model.items('extraction')).toEqual([]);
  expect(stateOf(v, undefined)).toBe('off');
  await readAgain(v, idOf('scan.pdf'));
  await read();
  expect(docOf('scan.pdf')?.status?.v).toBe('ready');
  expect(docOf('other.pdf')).toBeUndefined();
});

describe('sensitive values while locked fields are on', () => {
  const PASSPORT = [
    'PASSPORT',
    'P<UTOERIKSSON<<ANNA<MARIA<<<<<<<<<<<<<<<<<<<',
    'L898902C36UTO7408122F1204159ZE184226B<<<<<10',
  ].join('\n');
  beforeEach(async () => {
    await start([{ name: 'scan.pdf' }]);
    Object.defineProperty(v.model, 'locked', { value: { value: true, peek: () => true } });
  });
  const number = () =>
    docOf('scan.pdf')?.suggestion?.v?.fields.find(({ key }) => key === 'passportNumber');

  it('are sealed for this file', async () => {
    fieldLock.value = testFieldLock();
    await read(says(PASSPORT));
    const found = number();
    expect(found).toMatchObject({ value: null, quote: null, sensitive: true });
    const opened = found && (await openField(idOf('scan.pdf'), found));
    expect(opened?.value).toBe('L898902C3');
    expect(opened?.quote).toContain('L898902C3');
  });

  it('are in no stored quote of another field, whoever read it', async () => {
    fieldLock.value = testFieldLock();
    activeProvider.value = fakeProvider([
      reading({
        typeId: 'insurance.vehicle',
        documentTypeId: 'insurance.policy',
        fields: [
          { key: 'policyNumber', value: 'HM-7731902', page: 1, quote: 'HM-7731902' },
          { key: 'insurer', value: 'Harbour', page: 1, quote: 'Harbour, no. HM 7731 902' },
          { key: 'policyholder', value: 'Sam', page: 1, quote: 'for Sam' },
        ],
      }),
    ]);
    await read(says('Car insurance policy\nHarbour, no. HM 7731 902 (HM-7731902) for Sam'));
    const { fields = [] } = docOf('scan.pdf')?.suggestion?.v ?? {};
    expect(fields.map(({ key, page, quote }) => [key, page, quote])).toEqual([
      ['policyNumber', 1, null],
      ['insurer', 1, null],
      ['policyholder', 1, 'for Sam'],
    ]);
  });

  it('are in no quote of a plan', async () => {
    fieldLock.value = testFieldLock();
    const fields = [
      field('policyNumber', 'HM-7731902', { sensitive: true }),
      field('insurer', 'Harbour', { quote: 'Harbour, no. HM 7731 902' }),
    ];
    const ids = { fileId: idOf('scan.pdf'), extractionId: 'x' };
    const place = { to: 'page', pageId: 'p' } as const;
    const plan = await buildPlan(v, ids, decision({ place, fields }));
    expect(plan.fields.map(({ quote }) => quote)).toEqual([null, null]);
  });

  it('are left out when this device is locked, and the item is not clear', async () => {
    await read(says(PASSPORT));
    expect(number()).toMatchObject({ value: null, quote: null, warning: LEFT_OUT });
    const id = idOf('scan.pdf');
    const file = v.model.files.value.get(id);
    expect(file && clearDecision(v, file, extractionOf(v, id), () => 'Sam')).toBeNull();
  });
});

it('gives the file to the first who asks, before the rest of the Inbox', async () => {
  await start([{ name: 'a.pdf' }, { name: 'b.pdf' }, { name: 'c.pdf' }]);
  await readAgain(v, idOf('c.pdf'));
  const order: string[] = [];
  await read(async (file, ...rest) => {
    order.push(((await file.text()).match(/^\w/) ?? [''])[0]);
    return says(POLICY)(file, ...rest);
  });
  expect(order[0]).toBe('c');
});

it('waits for a household that is only just made', async () => {
  w = world();
  sam = w.person('sam');
  const app = await w.app(sam);
  ref = await createVault(app, { name: 'New' });
  v = await w.open(sam, ref);
  await uploadTo(v, { to: 'inbox' }, new File(['x'], 'x.txt'), { source: 'upload' });
  await read();
  expect(docOf('x.txt')?.status?.v).toBe('ready');
});
