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
import { deferred, settle } from '../core/testing.ts';
import { GoogleError } from '../google/http.ts';
import type { ReadDocument } from '../pipeline/types.ts';
import { DocumentError } from '../preview/problem.ts';
import { embedder } from '../suggest/embed.ts';
import { sharedWords } from '../suggest/embed.testing.ts';
import { fieldLock } from '../vault/fieldLock.ts';
import { createVault } from '../vault/open.ts';
import type { OpenVault, VaultRef } from '../vault/open.ts';
import { trashFile, uploadTo } from '../vault/ops/files.ts';
import { editExtraction, extractionOf, stateOf, turnSuggestions } from './extraction.ts';
import { buildPlan, clearDecision, LEFT_OUT, openField } from './plan.ts';
import { readAgain, readInbox } from './read.ts';
import { decision, field } from './testing.ts';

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

async function start(inbox: VaultSpec['inbox'], o: Partial<DeviceOptions> = {}): Promise<void> {
  w = world();
  sam = w.person('sam');
  ref = await seedVault(w.google, sam, { name: 'Rivers', inbox: inbox ?? [] });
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
