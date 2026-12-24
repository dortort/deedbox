import type { FakeUser } from '@deedbox/fake-google';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { testFieldLock } from '../../test/fieldLock.ts';
import { seedVault } from '../../test/seed.ts';
import type { VaultSpec } from '../../test/seed.ts';
import { world } from '../../test/world.ts';
import type { World } from '../../test/world.ts';
import { settle } from '../core/testing.ts';
import { LockedFields } from '../core/errors.ts';
import { autoReminders } from '../reminders/auto.ts';
import { live } from '../sync/registers.ts';
import { fieldLock } from '../vault/fieldLock.ts';
import type { ActivityEvent, PageDoc } from '../vault/formats.ts';
import type { OpenVault, VaultRef } from '../vault/open.ts';
import { disconnect } from '../vault/ops/connections.ts';
import { createFolder, trashFile, trashFolder, uploadTo } from '../vault/ops/files.ts';
import { editPage, trashPage } from '../vault/ops/pages.ts';
import { accept, finishAccepts } from './accept.ts';
import { editExtraction, extractionOf } from './extraction.ts';
import { buildPlan } from './plan.ts';
import type { Decision } from './plan.ts';
import { decision, field, suggestion } from './testing.ts';

const SLOW = 60_000;
const DAY = 86_400_000;
const never = new AbortController().signal;

const HOUSEHOLD: VaultSpec = {
  name: 'Rivers',
  pages: [
    { type: 'family.person', title: 'Sam Rivers', id: 'sam' },
    {
      type: 'insurance.vehicle',
      title: 'Volvo V60',
      id: 'volvo',
      fields: { insurer: 'Harbour Mutual', renewalDate: '2027-03-11' },
    },
  ],
  inbox: [{ name: 'scan.pdf' }],
};

const NEW_CAR: Decision = decision({
  place: { create: { type: 'insurance.vehicle', title: 'Car insurance' }, slot: 'policy' },
  name: 'Car insurance 2027.pdf',
  docType: 'insurance.policy',
  summary: 'The car is insured for a year.',
  keywords: ['car'],
  fields: [
    field('policyNumber', 'HM-7731902', { sensitive: true }),
    field('renewalDate', '2028-03-11'),
  ],
  reminders: [
    { ruleId: 'renewal', title: 'Policy renewal', due: '2028-03-11' },
    { ruleId: null, title: 'Tell them about the new address', due: '2027-04-01' },
  ],
  connections: ['sam'],
  company: 'Allianz',
});

let w: World;
let sam: FakeUser;
let ref: VaultRef;
let v: OpenVault;

async function start(spec: VaultSpec = HOUSEHOLD): Promise<void> {
  w = world();
  sam = w.person('sam');
  ref = await seedVault(w.google, sam, spec);
  v = await w.open(sam, ref);
  await w.clock.advance(1000);
}

beforeEach(() => start());
afterEach(() => {
  fieldLock.value = null;
});

const fileNamed = (name: string, at = v) =>
  [...at.model.files.value.values()].find(({ item }) => item.name === name);
const inboxId = () => fileNamed('scan.pdf')?.id ?? '';
const pagesOf = (type: string, at = v) =>
  [...at.model.pages.value.values()].filter((page) => page.type?.id === type);
const docOf = (title: string, at = v): PageDoc | undefined =>
  [...at.model.pages.value.values()].find((page) => page.title === title)?.doc;

/** What the activity says about filing, on Drive and in the browsers `on`, each event once. */
async function acceptEvents(...on: OpenVault[]): Promise<ActivityEvent[]> {
  const stored = [...w.google.files.values()]
    .filter(({ name }) => name.endsWith('.jsonl'))
    .flatMap(({ content }) => new TextDecoder().decode(content).split('\n').filter(Boolean))
    .map((line) => JSON.parse(line) as ActivityEvent);
  const unsent = await Promise.all(on.map(({ app, id }) => app.cache.events(id)));
  const events = [...stored, ...unsent.flat()].filter(({ type }) => type === 'inbox.accept');
  return [...new Map(events.map((event) => [event.id, event])).values()];
}

/** Everything about the filed car policy, as another device would find it on Drive. */
async function expectFiledOnce(): Promise<void> {
  const other = await w.open(sam, ref);
  await other.feed.rebuild();
  expect(w.tree('Rivers/Insurance').filter((path) => path.includes('Car insurance'))).toEqual([
    'Rivers/Insurance/Car insurance',
    'Rivers/Insurance/Car insurance/Policy Document',
    'Rivers/Insurance/Car insurance/Policy Document/Car insurance 2027.pdf',
    'Rivers/Insurance/Car insurance/page.json',
  ]);
  expect(w.tree('Rivers/Inbox')).toEqual(['Rivers/Inbox']);
  expect(w.tree('Rivers/_system/inbox')).toEqual(['Rivers/_system/inbox']);
  expect(w.tree('Rivers/Contacts').filter((path) => path.endsWith('page.json'))).toHaveLength(1);
  const file = fileNamed('Car insurance 2027.pdf', other);
  expect(file?.entry).toMatchObject({
    docType: 'insurance.policy',
    summary: 'The car is insured for a year.',
    keywords: ['car'],
    extracted: { renewalDate: '2028-03-11' },
  });
  const doc = docOf('Car insurance', other);
  expect(doc?.fields['policyNumber']).toMatchObject({ v: 'HM-7731902', src: file?.id });
  const reminders = live(doc?.reminders ?? {});
  expect(Object.keys(reminders)).toHaveLength(2);
  expect(reminders['auto:renewal']?.v).toEqual({
    title: 'Policy renewal',
    due: '2028-03-11',
    notify: ['P0D', 'P7D'],
    repeat: 'YEARLY',
    notes: '',
    auto: 'renewal',
  });
  const [contact] = pagesOf('contacts.company', other);
  expect(Object.keys(live(doc?.connections ?? {})).toSorted()).toEqual(
    ['sam', contact?.id ?? ''].toSorted(),
  );
  expect(live(docOf('Sam Rivers', other)?.connections ?? {})).toHaveProperty([
    other.model.pages.value.get(file?.pageId ?? '')?.id ?? '',
  ]);
}

it('files an item with everything that was decided', async () => {
  const pageId = await accept(v, inboxId(), NEW_CAR);
  expect(v.model.pages.value.get(pageId ?? '')?.title).toBe('Car insurance');
  await w.clock.advance(120_000);
  await expectFiledOnce();
});

it('tells in one event what came of a document', async () => {
  const id = inboxId();
  const said = suggestion({ tier: 'model' });
  await editExtraction(v, id, (e) => e.set(['suggestion'], said as never));
  const pageId = await accept(v, id, NEW_CAR);
  const page = v.model.pages.value.get(pageId ?? '');
  const [company] = pagesOf('contacts.company');
  await w.clock.advance(120_000);
  const [event, ...others] = await acceptEvents();
  expect(others).toEqual([]);
  expect(event).toMatchObject({
    file: id,
    page: page?.id,
    title: 'Car insurance',
    created: [page?.folderId, page?.recordId, company?.folderId, company?.recordId],
    data: {
      tier: 'model',
      fields: ['policyNumber', 'renewalDate'],
      reminders: ['auto:renewal', expect.any(String)],
      connections: ['sam', company?.id],
    },
  });
  expect(JSON.stringify(event)).not.toContain('HM-7731902');
});

it('counts as created only what is new', async () => {
  const company = { type: 'contacts.company', title: 'Allianz' };
  await start({ ...HOUSEHOLD, pages: [...(HOUSEHOLD.pages ?? []), company] });
  await accept(v, inboxId(), { ...NEW_CAR, place: { to: 'page', pageId: 'volvo' } });
  await settle(5);
  const [event] = await acceptEvents(v);
  expect(event).toMatchObject({
    page: 'volvo',
    created: [],
    data: { tier: null, connections: ['sam', pagesOf('contacts.company')[0]?.id] },
  });
});

describe('an accept that is interrupted', () => {
  // Losing the answer to one request leaves Drive as losing the next request does.
  it(
    'is finished once, wherever it stopped',
    async () => {
      const run = { n: 0, isWhole: false };
      while (!run.isWhole) {
        run.n += 1;
        await start();
        const { state, ...dying } = w.dying(run.n, true);
        state.armed = false;
        const device = await w.open(sam, ref, dying);
        const id = fileNamed('scan.pdf', device)?.id ?? '';
        state.armed = true;
        void accept(device, id, NEW_CAR).then(
          () => (run.isWhole = !state.dead),
          () => {},
        );
        while (!state.dead && !run.isWhole) await settle(1);
        device.feed.stop();

        const stored = [...w.google.files.values()].find(({ name }) => name === `${id}.json`);
        const isDecided = new TextDecoder().decode(stored?.content).includes('"accepted"');
        v = await w.open(sam, ref);
        if (isDecided) await finishAccepts(v, never);
        else await accept(v, id, NEW_CAR);
        await v.docs.flush();
        await expectFiledOnce();
        await settle(1);
        expect(await acceptEvents(device, v)).toHaveLength(1);
      }
      expect(run.n).toBeGreaterThan(25);
    },
    5 * SLOW,
  );
});

describe('two people who accept the same item', () => {
  const OURS = decision({
    ...NEW_CAR,
    place: { create: { type: 'insurance.vehicle', title: 'Our car' }, slot: 'policy' },
    company: null,
  });

  it('get one record, whoever comes second', async () => {
    const other = await w.open(sam, ref);
    const id = inboxId();
    const first = await accept(v, id, NEW_CAR);
    expect(await accept(other, id, OURS)).toBe(first);
    await other.feed.poll();
    expect(pagesOf('insurance.vehicle', other).map(({ title }) => title)).toEqual(
      expect.arrayContaining(['Volvo V60', 'Car insurance']),
    );
  });

  it('get one record when both do it at once', async () => {
    const other = await w.open(sam, ref);
    const id = inboxId();
    const both = Promise.all([accept(v, id, NEW_CAR), accept(other, id, OURS)]);
    await w.clock.advance(120_000);
    const [mine, theirs] = await both;
    expect(mine).toBe(theirs);
    const late = await w.open(sam, ref);
    await late.feed.rebuild();
    expect(pagesOf('insurance.vehicle', late)).toHaveLength(2);
    expect(late.model.files.value.get(id)?.pageId).toBe(mine);
    expect(late.model.items('extraction')).toEqual([]);
  });

  it('get one record when only one of them has the suggestion yet', async () => {
    const other = await w.open(sam, ref);
    const id = inboxId();
    await editExtraction(v, id, (e) => e.set(['status'], 'ready'));
    await v.docs.flush();
    const first = await accept(other, id, OURS);
    await finishAccepts(v, never);
    expect(await accept(v, id, NEW_CAR)).toBe(first);
    expect(w.tree('Rivers/_system/inbox')).toHaveLength(1);
  });
});

describe('a renewal', () => {
  const renewal = decision({
    place: { to: 'page', pageId: 'volvo', slot: 'policy' },
    name: 'Policy 2027.pdf',
    docType: 'insurance.renewal',
    fields: [field('renewalDate', '2028-03-11')],
    reminders: [{ ruleId: 'renewal', title: 'Policy renewal', due: '2028-03-11' }],
  });

  it('takes the place of the old document and moves the reminder', async () => {
    const [seeded] = HOUSEHOLD.pages?.slice(1) ?? [];
    await start({ ...HOUSEHOLD, inbox: [{ name: 'old.pdf' }, { name: 'scan.pdf' }] });
    expect(seeded?.id).toBe('volvo');
    const old = fileNamed('old.pdf')?.id ?? '';
    await accept(v, old, {
      ...renewal,
      name: 'Policy 2026.pdf',
      fields: [],
      docType: 'insurance.policy',
      reminders: [{ ruleId: 'renewal', title: 'Policy renewal', due: '2027-03-11' }],
    });
    await editPage(v, 'volvo', (e) => {
      const known = docOf('Volvo V60')?.reminders['auto:renewal']?.v;
      if (known) e.reminder('auto:renewal', { ...known, notes: 'Compare prices first' });
      e.reminderState('auto:renewal', { doneThrough: '2027-03-11' });
    });
    await w.clock.advance(1000);

    await accept(v, inboxId(), renewal);
    expect(w.tree('Rivers/Insurance/Volvo V60').slice(1)).toEqual([
      'Rivers/Insurance/Volvo V60/Policy 2026.pdf',
      'Rivers/Insurance/Volvo V60/Policy Document',
      'Rivers/Insurance/Volvo V60/Policy Document/Policy 2027.pdf',
      'Rivers/Insurance/Volvo V60/page.json',
    ]);
    const doc = docOf('Volvo V60');
    expect(doc?.files[old]?.v?.docType).toBe('insurance.policy');
    // Not the first type of the slot, which a file without one would get.
    const filed = fileNamed('Policy 2027.pdf')?.id ?? '';
    expect(doc?.files[filed]?.v?.docType).toBe('insurance.renewal');
    expect(doc?.fields['renewalDate']?.v).toBe('2028-03-11');
    expect(Object.keys(live(doc?.reminders ?? {}))).toEqual(['auto:renewal']);
    expect(doc?.reminders['auto:renewal']?.v).toMatchObject({
      due: '2028-03-11',
      notes: 'Compare prices first',
    });
    expect(doc?.reminderState['auto:renewal']?.v?.doneThrough).toBe('2027-03-11');
  });

  it('leaves the declarations beside the policy, and takes the place of older ones', async () => {
    const inbox = ['policy.pdf', 'old.pdf', 'new.pdf'].map((name) => ({ name }));
    await start({ ...HOUSEHOLD, inbox });
    const types = ['insurance.policy', 'insurance.declarations', 'insurance.declarations'];
    for (const [i, { name }] of inbox.entries()) {
      const docType = types[i] ?? null;
      await accept(v, fileNamed(name)?.id ?? '', {
        ...renewal,
        name,
        docType,
        fields: [],
        reminders: [],
      });
      await w.clock.advance(1000);
    }
    const folder = 'Rivers/Insurance/Volvo V60/Policy Document';
    expect(w.tree(folder)).toEqual([folder, `${folder}/new.pdf`, `${folder}/policy.pdf`]);
    const typeOf = (name: string) => fileNamed(name)?.entry?.docType;
    expect(inbox.map(({ name }) => typeOf(name))).toEqual(types);
  });

  it('keeps a reminder quiet that somebody did not want', async () => {
    await accept(v, inboxId(), { ...renewal, reminders: [] });
    const doc = docOf('Volvo V60');
    expect(doc?.reminders).toEqual({});
    expect(doc?.reminderState['auto:renewal']?.v).toEqual({ doneThrough: null, muted: true });
  });

  it('gives the reminder that the rules of the record would add', async () => {
    await accept(v, inboxId(), renewal);
    const page = v.model.pages.value.get('volvo');
    const values = Object.fromEntries(
      Object.entries(page?.doc.fields ?? {}).map(([key, register]) => [key, register.v]),
    );
    const wanted = page?.type ? autoReminders(page.type, values) : [];
    expect(wanted).toHaveLength(1);
    const missing = wanted.filter(
      ({ due, ruleId }) => page?.doc.reminders[`auto:${ruleId}`]?.v?.due !== due,
    );
    expect(missing).toEqual([]);
  });
});

describe('what somebody did in between', () => {
  async function decide(said: Decision): Promise<string> {
    const fileId = inboxId();
    const extractionId = await editExtraction(v, fileId, () => {});
    const plan = await buildPlan(v, { fileId, extractionId }, said);
    await editExtraction(v, fileId, (e) => e.set(['accepted'], plan as never));
    await w.clock.advance(1000);
    return fileId;
  }
  const intoVolvo = decision({
    place: { to: 'page', pageId: 'volvo' },
    fields: [field('renewalDate', '2028-03-11'), field('startDate', '2027-03-12')],
    reminders: [{ ruleId: 'renewal', title: 'Policy renewal', due: '2028-03-11' }],
  });

  it('stays: a field, a reminder and a connection', async () => {
    const id = await decide(decision({ ...intoVolvo, connections: ['sam'] }));
    const accepted = extractionOf(v, id)?.doc.accepted;
    await editPage(v, 'volvo', (e) => e.field('renewalDate', '2028-04-01'));
    await finishAccepts(v, never);
    expect(docOf('Volvo V60')?.fields['renewalDate']?.v).toBe('2028-04-01');
    expect(docOf('Volvo V60')?.fields['startDate']).toMatchObject({ v: '2027-03-12', src: id });
    expect(Object.keys(live(docOf('Volvo V60')?.reminders ?? {}))).toEqual(['auto:renewal']);

    // As if the end had been cut off, and another device finished it a day later.
    await editPage(v, 'volvo', (e) => e.reminder('auto:renewal', null));
    await disconnect(v, 'volvo', 'sam');
    await editExtraction(v, id, (e) => accepted && e.adopt(['accepted'], accepted));
    await finishAccepts(v, never);
    expect(v.model.items('extraction')).toEqual([]);
    expect(live(docOf('Volvo V60')?.reminders ?? {})).toEqual({});
    expect(live(docOf('Volvo V60')?.connections ?? {})).toEqual({});
  });

  it('stays: a document that was put into the folder', async () => {
    await start({ ...HOUSEHOLD, inbox: [{ name: 'scan.pdf' }] });
    await decide(
      decision({
        place: { to: 'page', pageId: 'volvo', slot: 'policy' },
        docType: 'insurance.policy',
      }),
    );
    const newer = new File(['newer'], 'newer.pdf', { type: 'application/pdf' });
    await uploadTo(v, { to: 'page', pageId: 'volvo', slot: 'policy' }, newer, {
      source: 'upload',
    });
    await finishAccepts(v, never);
    const folder = 'Rivers/Insurance/Volvo V60/Policy Document';
    expect(w.tree(folder)).toEqual([folder, `${folder}/newer.pdf`, `${folder}/scan.pdf`]);
  });

  it('stays: a connection that is removed on one side so far', async () => {
    await decide(decision({ ...intoVolvo, connections: ['sam'] }));
    await editPage(v, 'sam', (e) => e.connection('volvo', { auto: false }));
    await editPage(v, 'sam', (e) => e.connection('volvo', null));
    await finishAccepts(v, never);
    expect(docOf('Volvo V60')?.connections).toEqual({});
    expect(live(docOf('Sam Rivers')?.connections ?? {})).toEqual({});
  });

  it('counts: without the folder the document goes to the record itself', async () => {
    const folderId = await createFolder(v, 'volvo', 'Claims');
    const place = { to: 'page', pageId: 'volvo', folderId } as const;
    await decide(decision({ place }));
    await trashFolder(v, folderId);
    await finishAccepts(v, never);
    expect(w.tree('Rivers/Insurance/Volvo V60')).toContain('Rivers/Insurance/Volvo V60/scan.pdf');
  });

  it('waits for the connection with everything that is still to be done', async () => {
    let isOffline = false;
    const inbox = [{ name: 'scan.pdf' }, { name: 'other.pdf' }];
    await start({ ...HOUSEHOLD, inbox });
    v = await w.open(sam, ref, {
      before() {
        if (isOffline) throw new TypeError('fetch failed');
      },
    });
    const first = await decide(intoVolvo);
    const second = fileNamed('other.pdf')?.id ?? '';
    const extractionId = await editExtraction(v, second, () => {});
    const plan = await buildPlan(v, { fileId: second, extractionId }, intoVolvo);
    await editExtraction(v, second, (e) => e.set(['accepted'], plan as never));
    await v.docs.flush();
    isOffline = true;
    const list = vi.spyOn(v.app.drive, 'list');
    const ended = finishAccepts(v, never).catch((error: unknown) => error);
    await w.clock.advance(5 * 60_000);
    expect(await ended).toMatchObject({ kind: 'offline' });
    // It did not go on to the second one.
    expect(list).toHaveBeenCalledTimes(1);
    for (const id of [first, second]) {
      expect(extractionOf(v, id)?.doc.accepted?.v).toBeTruthy();
      expect(v.model.files.value.get(id)?.status).toBe('inbox');
    }
  });

  it('counts: a file that was deleted is not filed', async () => {
    const id = await decide(NEW_CAR);
    await trashFile(v, id);
    await finishAccepts(v, never);
    expect(pagesOf('insurance.vehicle')).toHaveLength(1);
    expect(v.model.items('extraction')).toEqual([]);
  });

  it('counts: without the record the item waits again', async () => {
    const id = await decide(intoVolvo);
    await trashPage(v, 'volvo');
    await expect(finishAccepts(v, never)).rejects.toThrow(/gone/);
    expect(v.model.files.value.get(id)?.status).toBe('inbox');
    expect(extractionOf(v, id)?.doc.accepted?.v).toBeNull();
    await finishAccepts(v, never);
  });
});

it('takes the details out of the record a document did not belong to', async () => {
  const id = inboxId();
  const passport = decision({
    place: { to: 'page', pageId: 'sam' },
    docType: 'family.passport',
    fields: [field('passportNumber', '533401372'), field('passportExpires', '2031-06-14')],
  });
  await accept(v, id, passport);
  await editPage(v, 'sam', (e) => e.field('birthDate', '1984-02-01'));
  await editExtraction(v, id, () => {});
  await accept(v, id, {
    ...passport,
    place: { create: { type: 'family.person', title: 'Kim Rivers' } },
    leave: 'sam',
  });
  expect(Object.keys(live(docOf('Sam Rivers')?.fields ?? {}))).toEqual(['birthDate']);
  expect(docOf('Kim Rivers')?.fields['passportExpires']?.v).toBe('2031-06-14');
  expect(v.model.files.value.get(id)?.pageId).toBe(docOf('Kim Rivers')?.id);
});

it('says so when the decision cannot be saved, and keeps it', async () => {
  let isOffline = false;
  const device = await w.open(sam, ref, {
    before(r) {
      if (isOffline && r.method !== 'GET') throw new TypeError('fetch failed');
    },
  });
  const id = inboxId();
  await editExtraction(device, id, (e) => e.set(['status'], 'ready'));
  await device.docs.flush();
  isOffline = true;
  const failure = accept(device, id, NEW_CAR).catch((error: unknown) => error);
  await w.clock.advance(5 * 60_000);
  expect(await failure).toMatchObject({ kind: 'offline' });
  isOffline = false;
  await finishAccepts(device, never);
  await w.clock.advance(120_000);
  await expectFiledOnce();
});

describe('with locked fields', () => {
  beforeEach(() => {
    fieldLock.value = testFieldLock();
    Object.defineProperty(v.model, 'locked', { value: { value: true, peek: () => true } });
  });

  it('keeps the number sealed in the plan and in the record', async () => {
    const id = inboxId();
    await accept(v, id, NEW_CAR);
    await w.clock.advance(120_000);
    const stored = [...w.google.files.values()].map(({ content }) =>
      new TextDecoder().decode(content),
    );
    expect(stored.filter((text) => text.includes('HM-7731902'))).toEqual([]);
    const page = pagesOf('insurance.vehicle').find(({ title }) => title === 'Car insurance');
    const { e } = page?.doc.fields['policyNumber'] ?? {};
    expect(e && (await fieldLock.peek()?.open(page?.id ?? '', 'policyNumber', e))).toBe(
      'HM-7731902',
    );
  });

  it('leaves a plan alone that this device cannot open', async () => {
    const fileId = inboxId();
    const extractionId = await editExtraction(v, fileId, () => {});
    const plan = await buildPlan(v, { fileId, extractionId }, NEW_CAR);
    await editExtraction(v, fileId, (e) => e.set(['accepted'], plan as never));
    fieldLock.value = null;
    await finishAccepts(v, never);
    expect(v.model.files.value.get(fileId)?.status).toBe('inbox');
    await expect(accept(v, fileId, { ...NEW_CAR, fields: [] })).rejects.toThrow(LockedFields);
    expect(pagesOf('insurance.vehicle')).toHaveLength(1);
  });
});

it('trashes what nobody waits for after a day', async () => {
  const id = inboxId();
  await editExtraction(v, id, (e) => e.set(['status'], 'ready'));
  await v.docs.flush();
  const clock = { ...w.clock, now: () => w.clock.now() + 2 * DAY };
  const tomorrow = { ...v, app: { ...v.app, clock } };
  await finishAccepts(tomorrow, never);
  expect(extractionOf(v, id)).toBeDefined();
  await trashFile(v, id);
  await finishAccepts(v, never);
  expect(extractionOf(v, id)).toBeDefined();
  await finishAccepts(tomorrow, never);
  expect(extractionOf(v, id)).toBeUndefined();
  expect(w.tree('Rivers/_system/inbox')).toHaveLength(1);
});
