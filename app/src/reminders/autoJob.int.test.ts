import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { FakeUser } from '@deedbox/fake-google';
import { seedVault } from '../../test/seed.ts';
import type { SeedRole } from '../../test/seed.ts';
import { world } from '../../test/world.ts';
import type { World } from '../../test/world.ts';
import { householdHistory } from '../activity/household.ts';
import { accept } from '../inbox/accept.ts';
import { decision, field } from '../inbox/testing.ts';
import { live } from '../sync/registers.ts';
import type { ActivityEvent } from '../vault/formats.ts';
import type { OpenVault, VaultRef } from '../vault/open.ts';
import { archivePage, changeType, editPage } from '../vault/ops/pages.ts';
import { updateAutoReminders } from './autoJob.ts';
import { complete, nextDue } from './schedule.ts';

const MINUTE = 60_000;
const ID = 'auto:renewal';
const never = new AbortController().signal;
const HOUSEHOLD = {
  name: 'Rivers',
  pages: [
    {
      id: 'house',
      type: 'insurance.home',
      title: 'House',
      fields: { renewalDate: '2027-03-11' },
    },
  ],
  inbox: [{ name: 'renewal.pdf' }],
};

let w: World;
let sam: FakeUser;
let ref: VaultRef;
let v: OpenVault;

beforeEach(async () => {
  w = world();
  sam = w.person('sam');
  ref = await seedVault(w.google, sam, HOUSEHOLD);
  v = await w.open(sam, ref);
  await w.clock.advance(1000);
});
afterEach(() => vi.restoreAllMocks());

const docOf = (at = v) => {
  const doc = at.model.pages.value.get('house')?.doc;
  if (!doc) throw new Error('the record is there');
  return doc;
};
const reminder = (at = v) => live(docOf(at).reminders)[ID]?.v;
const next = (at = v) => {
  const known = reminder(at);
  return known ? nextDue(known, docOf(at).reminderState[ID]?.v) : undefined;
};
const update = (at = v) => updateAutoReminders(at, never);
const setDate = (date: string | null, at = v) =>
  editPage(at, 'house', (e) => e.field('renewalDate', date));
/** A household of somebody else, as a member of it has it, and as its owner does. */
async function openAs(as: SeedRole): Promise<[OpenVault, OpenVault]> {
  w = world();
  const kim = w.person('kim');
  ref = await seedVault(w.google, kim, HOUSEHOLD, { as });
  const owner = await w.open(w.google.user('owner@example.com'), { ...ref, role: 'owner' });
  const member = await w.open(kim, ref);
  await w.clock.advance(1000);
  return [member, owner];
}
/** Until everybody has saved and seen what the others did. */
async function sync(...all: OpenVault[]) {
  await w.clock.advance(2 * MINUTE);
  for (const one of all) await one.feed.poll();
  await w.clock.advance(MINUTE);
}
async function types(at = v): Promise<string[]> {
  await w.clock.advance(0);
  const events = (await at.app.cache.events(at.id)) as ActivityEvent[];
  return events.map(({ type }) => type);
}

it('two devices derive one reminder, and the slower one undoes nothing', async () => {
  const other = await w.open(sam, ref);
  await w.clock.advance(1000);
  await update();
  await editPage(v, 'house', (e) => {
    const known = reminder();
    if (known) e.reminder(ID, { ...known, notes: 'Compare prices first' });
    e.reminderState(ID, { muted: true });
  });
  await w.clock.advance(MINUTE);
  expect(reminder(other)).toBeUndefined();
  await update(other);
  await sync(v, other);
  for (const at of [v, other, await w.open(sam, ref)]) {
    expect(Object.keys(live(docOf(at).reminders))).toEqual([ID]);
    expect(reminder(at)).toMatchObject({ due: '2027-03-11', notes: 'Compare prices first' });
    expect(docOf(at).reminderState[ID]?.v?.muted).toBe(true);
  }
});

it('is one entry in the history, of whoever has set the date', async () => {
  const [member, owner] = await openAs('full');
  // Nobody has a reminder for this date yet when both derive it.
  await setDate('2027-05-14', owner);
  await sync(owner, member);
  await Promise.all([update(owner), update(member)]);
  await setDate('2027-06-01', owner);
  await sync(owner, member);
  await Promise.all([update(member), update(owner)]);
  await w.clock.advance(8 * MINUTE);
  for (const at of [member, owner]) {
    await at.feed.poll();
    const history = householdHistory(at);
    await history.refresh();
    const events = (history.entries.value ?? []).map(({ event }) => event);
    expect(events.filter(({ type }) => type === 'reminder.create')).toMatchObject([
      { by: owner.me, data: { id: ID } },
    ]);
    expect(events.filter(({ by }) => by === member.me)).toEqual([]);
    expect(events.filter(({ type }) => type.startsWith('outside.change'))).toEqual([]);
  }
});

it('writes nothing when nothing changed', async () => {
  await update();
  await sync(v);
  w.google.requests.length = 0;
  const before = await types();
  await update();
  await w.clock.advance(MINUTE);
  expect(w.google.requests).toEqual([]);
  expect(await types()).toEqual(before);
});

it('a date that goes takes the reminder along, and brings its state back', async () => {
  await update();
  await editPage(v, 'house', (e) => e.reminderState(ID, { muted: true }));
  await setDate(null);
  await update();
  expect(reminder()).toBeUndefined();
  await setDate('2028-03-11');
  await update();
  expect(reminder()?.due).toBe('2028-03-11');
  expect(docOf().reminderState[ID]?.v?.muted).toBe(true);
});

it('accepting a renewal moves the due date, and the job has nothing to add', async () => {
  await update();
  const known = reminder();
  if (!known) throw new Error('the reminder was made');
  await editPage(v, 'house', (e) =>
    e.reminderState(ID, { doneThrough: complete(known, null, '2027-03-11') }),
  );
  const [file] = [...v.model.files.value.values()].filter(({ status }) => status === 'inbox');
  await accept(
    v,
    file?.id ?? '',
    decision({
      place: { to: 'page', pageId: 'house' },
      fields: [field('renewalDate', '2028-04-02')],
      reminders: [{ ruleId: 'renewal', title: 'Policy renewal', due: '2028-04-02' }],
    }),
  );
  expect(next()).toBe('2028-04-02');
  const made = docOf().reminders;
  await update();
  expect(docOf().reminders).toEqual(made);
});

it('a reminder that was declined in the Inbox comes muted', async () => {
  await editPage(v, 'house', (e) => e.field('renewalDate', null));
  const [file] = [...v.model.files.value.values()].filter(({ status }) => status === 'inbox');
  await w.clock.advance(1000);
  const place = { to: 'page', pageId: 'house' } as const;
  await accept(
    v,
    file?.id ?? '',
    decision({ place, fields: [field('renewalDate', '2028-04-02')] }),
  );
  await update();
  expect(reminder()?.due).toBe('2028-04-02');
  expect(docOf().reminderState[ID]?.v?.muted).toBe(true);
});

it('one person marks it done while the job moves the date, and both survive', async () => {
  const [kims, owners] = await openAs('full');
  await update(owners);
  await sync(owners, kims);
  // Neither has seen what the other does here.
  await editPage(kims, 'house', (e) => e.reminderState(ID, { doneThrough: '2027-03-11' }));
  await setDate('2028-04-02', owners);
  await update(owners);
  await sync(kims, owners);
  for (const at of [kims, owners]) {
    expect(reminder(at)?.due).toBe('2028-04-02');
    expect(docOf(at).reminderState[ID]?.v?.doneThrough).toBe('2027-03-11');
    expect(next(at)).toBe('2028-04-02');
  }
});

it('leaves archived records alone, and a reminder of an earlier type', async () => {
  await archivePage(v, 'house', true);
  await update();
  expect(reminder()).toBeUndefined();
  await archivePage(v, 'house', false);
  await update();
  await changeType(v, 'house', 'insurance.travel');
  await setDate(null);
  await update();
  expect(reminder()?.due).toBe('2027-03-11');
});

it.each([
  ['full', '2027-03-11'],
  ['partial-edit', '2027-03-11'],
  ['partial-view', undefined],
] as const)('as %s', async (as, due) => {
  const [kims] = await openAs(as);
  await update(kims);
  expect(reminder(kims)?.due).toBe(due);
});

it('goes on with the other records when one fails', async () => {
  const spec = {
    name: 'Two',
    pages: ['a', 'b'].map((id) => ({
      ...HOUSEHOLD.pages[0],
      type: 'insurance.home',
      title: id,
      id,
    })),
  };
  const both = await w.open(sam, await seedVault(w.google, sam, spec));
  const due = (id: string) => both.model.pages.value.get(id)?.doc.reminders[ID]?.v?.due;
  vi.spyOn(both.docs, 'edit').mockRejectedValueOnce(new Error('broken'));
  await expect(update(both)).rejects.toThrow('broken');
  expect([due('a'), due('b')].filter(Boolean)).toHaveLength(1);
  await update(both);
  expect([due('a'), due('b')]).toEqual(['2027-03-11', '2027-03-11']);
});
