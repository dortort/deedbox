import { beforeEach, describe, expect, it, vi } from 'vitest';
import { seedVault } from '../../../test/seed.ts';
import type { SeedRole } from '../../../test/seed.ts';
import { world } from '../../../test/world.ts';
import type { World } from '../../../test/world.ts';
import { createJobs } from '../../jobs/runner.ts';
import type { ActivityEvent, Reminder } from '../../vault/formats.ts';
import type { OpenVault } from '../../vault/open.ts';
import { archivePage, editPage, trashPage } from '../../vault/ops/pages.ts';
import type { Listed } from './listing.ts';
import {
  householdRecord,
  householdRecordId,
  markDone,
  markNotDone,
  remove,
  saveReminder,
  setMuted,
  shownDate,
} from './changes.ts';
import feature from './feature.ts';
import { allReminders, canAdd, canChange, grouped, openRecords, pressingCount } from './listing.ts';

const toasts = vi.hoisted(() => ({ said: [] as { message: string; undo?: () => void }[] }));
vi.mock('../../shell/toasts.tsx', () => ({
  toast: (message: string, o: { action?: { run: () => void } } = {}) =>
    toasts.said.push({ message, ...(o.action && { undo: o.action.run }) }),
}));
vi.mock('../../shell/dialogs.tsx', () => ({ openDialog: vi.fn() }));

const SPEC = {
  name: 'Rivers',
  pages: [
    {
      id: 'house',
      type: 'insurance.home',
      title: 'House',
      fields: { renewalDate: '2027-03-11' },
    },
    { id: 'code', type: 'passwords.code', title: 'Alarm' },
  ],
};
const RENT: Reminder = {
  title: 'Pay the rent',
  due: '2026-08-31',
  notify: ['P0D'],
  repeat: 'MONTHLY',
  notes: '',
  auto: null,
};

let w: World;
let v: OpenVault;

async function open(as?: SeedRole) {
  w = world();
  const user = w.person('kim');
  v = await w.open(user, await seedVault(w.google, user, SPEC, as ? { as } : {}));
  await w.clock.advance(1000);
}
beforeEach(() => {
  toasts.said = [];
});

async function runJob(): Promise<void> {
  const jobs = createJobs(v, feature.jobs ?? []);
  await w.clock.advance(0);
  await jobs.request('auto-reminders');
  jobs.stop();
}
const add = (id: string, reminder: Partial<Reminder>, pageId = 'house') =>
  editPage(v, pageId, (e) => e.reminder(id, { ...RENT, ...reminder }));
const listed = (id: string): Listed => {
  const found = allReminders(v).find((one) => one.id === id);
  if (!found) throw new Error(`no reminder ${id}`);
  return found;
};
const undo = async () => {
  toasts.said.at(-1)?.undo?.();
  await w.clock.advance(0);
};
const lastSaid = () => toasts.said.at(-1)?.message;

describe.each([undefined, 'full', 'partial-edit'] as const)('as %s', (as) => {
  it('sees automatic reminders and changes any', async () => {
    await open(as);
    await runJob();
    expect(allReminders(v).map(({ title, next }) => [title, next])).toEqual([
      ['Policy renewal', '2027-03-11'],
    ]);
    expect([canAdd(v), openRecords(v).length]).toEqual([true, 2]);
    await saveReminder(v, 'house', { ...RENT, date: '2027-01-02' });
    expect(pressingCount(v)).toBe(0);
    const own = allReminders(v).find(({ reminder }) => reminder.auto === null);
    if (!own) throw new Error('it was saved');
    await markDone(v, own);
    expect(listed(own.id).next).toBe('2027-02-02');
    await remove(v, listed(own.id));
    expect(allReminders(v)).toHaveLength(1);
  });
});

it('a partial viewer sees reminders and changes none', async () => {
  w = world();
  const user = w.person('kim');
  const ref = await seedVault(w.google, user, SPEC, { as: 'partial-view' });
  const owner = await w.open(w.google.user('owner@example.com'), { ...ref, role: 'owner' });
  await editPage(owner, 'house', (e) => e.reminder('rent', RENT));
  await w.clock.advance(120_000);
  v = await w.open(user, ref);
  await w.clock.advance(1000);
  await runJob();
  const [one, ...others] = allReminders(v);
  if (!one) throw new Error('it is shared');
  expect(others).toEqual([]);
  expect(pressingCount(v)).toBe(1);
  expect([canAdd(v), canChange(v, one.page)]).toEqual([false, false]);
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  expect(await markDone(v, one)).toBe(false);
  expect(listed('rent').when).toBe('overdue');
  vi.restoreAllMocks();
});

describe('what a person does', () => {
  beforeEach(() => open());

  it('done covers what has passed, and can be undone at once or later', async () => {
    await add('rent', {});
    expect(listed('rent').when).toBe('overdue');
    await markDone(v, listed('rent'));
    // Today is 1 January, so the one of December is the last that has passed.
    expect(listed('rent')).toMatchObject({ next: '2027-01-31', when: 'later' });
    expect(lastSaid()).toMatch(/^“Pay the rent” is done\. Next on .*31/);
    await undo();
    expect(listed('rent').state.doneThrough).toBeNull();
    await markDone(v, listed('rent'));
    await markNotDone(v, listed('rent'));
    expect(listed('rent').next).toBe('2026-12-31');
    await add('once', { repeat: 'NONE' });
    await markDone(v, listed('once'));
    expect(lastSaid()).toBe('“Pay the rent” is done.');
    expect(grouped(allReminders(v)).done.map(({ id }) => id)).toEqual(['once']);
    await markNotDone(v, listed('once'));
    expect(grouped(allReminders(v)).done).toEqual([]);
  });

  it('a muted one is out of the way and does not count', async () => {
    await add('rent', {});
    expect(pressingCount(v)).toBe(1);
    await setMuted(v, listed('rent'), true);
    expect(pressingCount(v)).toBe(0);
    expect(grouped(allReminders(v))).toMatchObject({ open: [], muted: [{ id: 'rent' }] });
    await undo();
    expect(pressingCount(v)).toBe(1);
    await setMuted(v, listed('rent'), true);
    await setMuted(v, listed('rent'), false);
    expect(listed('rent').state.muted).toBe(false);
  });

  it('a removed one comes back as it was', async () => {
    await add('rent', {});
    await editPage(v, 'house', (e) =>
      e.reminderState('rent', { doneThrough: '2026-08-31', muted: true }),
    );
    const before = listed('rent');
    await remove(v, before);
    expect(allReminders(v)).toEqual([]);
    await undo();
    expect(listed('rent')).toMatchObject({ reminder: before.reminder, state: before.state });
  });

  it('says so when it could not be saved', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    await add('rent', {});
    const one = listed('rent');
    vi.spyOn(v.docs, 'edit').mockRejectedValue(new Error('newer'));
    expect(await remove(v, one)).toBe(false);
    expect(await setMuted(v, one, true)).toBe(false);
    expect(toasts.said.map(({ message }) => message)).toEqual([
      'The reminder could not be saved. Try again.',
      'The reminder could not be saved. Try again.',
    ]);
    vi.restoreAllMocks();
  });
});

describe('editing', () => {
  beforeEach(async () => {
    await open();
    await add('rent', {});
    await editPage(v, 'house', (e) => e.reminderState('rent', { doneThrough: '2027-01-31' }));
  });
  const save = (patch: Partial<Reminder & { date: string | null }>) => {
    const one = listed('rent');
    const { title, notify, repeat, notes } = one.reminder;
    return saveReminder(
      v,
      'house',
      { title, notify, repeat, notes, date: shownDate(one), ...patch },
      one,
    );
  };

  it('keeps the first day when only other things change', async () => {
    expect(shownDate(listed('rent'))).toBe('2027-02-28');
    await save({ title: 'Rent' });
    expect(listed('rent')).toMatchObject({ title: 'Rent', next: '2027-02-28' });
    expect(listed('rent').reminder.due).toBe('2026-08-31');
  });

  it('starts anew from another day', async () => {
    await save({ date: '2027-01-15' });
    expect(listed('rent')).toMatchObject({ next: '2027-01-15', state: { doneThrough: null } });
  });

  it('starts from the day it shows when it repeats in another way', async () => {
    await save({ repeat: 'WEEKLY' });
    expect(listed('rent').next).toBe('2027-02-28');
  });

  it('leaves the day of an automatic one to the record, also when that moved meanwhile', async () => {
    await runJob();
    const one = listed('auto:renewal');
    await editPage(v, 'house', (e) => e.field('renewalDate', '2028-03-11'));
    await runJob();
    const entry = { title: 'Compare', notify: [], repeat: 'NONE' as const, notes: 'x' };
    await saveReminder(v, 'house', { ...entry, date: null }, one);
    expect(listed('auto:renewal').reminder).toEqual({
      ...entry,
      due: '2028-03-11',
      auto: 'renewal',
    });
  });
});

it('reminders of the household share one record, also after it was archived', async () => {
  await open();
  const id = await householdRecord(v);
  expect(await householdRecordId(v)).toBe(id);
  await archivePage(v, id, true);
  expect(await householdRecord(v)).toBe(id);
  await saveReminder(v, id, { ...RENT, date: '2027-05-01' });
  expect(allReminders(v).map(({ page }) => page.title)).toEqual(['Household reminders']);
  expect(v.model.pages.value.get(id)?.category).toBe('resources');
});

it('the record of the household comes back after a member has deleted what the owner made', async () => {
  w = world();
  const kim = w.person('kim');
  const ref = await seedVault(w.google, kim, SPEC, { as: 'full' });
  const owner = await w.open(w.google.user('owner@example.com'), { ...ref, role: 'owner' });
  const id = await householdRecord(owner);
  await saveReminder(owner, id, { ...RENT, date: '2027-05-01' });
  await w.clock.advance(120_000);
  const { folderId, recordId } = owner.model.pages.value.get(id) ?? {};
  w.google.grant(kim, [folderId ?? '', recordId ?? '']);
  v = await w.open(kim, ref);
  expect(v.model.pages.value.has(id)).toBe(true);
  await trashPage(v, id);
  expect(v.model.pages.value.has(id)).toBe(false);
  await saveReminder(v, await householdRecord(v), { ...RENT, title: 'Alarms', date: '2027-06-01' });
  expect(allReminders(v).map(({ title }) => title)).toContain('Alarms');
});

it('lists by day, and leaves out what is archived', async () => {
  await open();
  const once = { repeat: 'NONE' as const };
  await add('b', { ...once, title: 'B', due: '2027-01-03' });
  await add('a', { ...once, title: 'A', due: '2027-01-03' });
  await add('first', { ...once, title: 'Z', due: '2027-01-02' });
  await add('month', { ...once, due: '2027-01-20' });
  await add('gone', {}, 'code');
  await archivePage(v, 'code', true);
  const { open: groups } = grouped(allReminders(v));
  expect(groups.map(({ when, items }) => [when, items.map(({ id }) => id)])).toEqual([
    ['week', ['first', 'a', 'b']],
    ['month', ['month']],
  ]);
});

it('activity names the reminder and the record, but nothing of Passwords', async () => {
  await open();
  await runJob();
  await add('rent', {});
  await add('secret', { title: 'Change 4711' }, 'code');
  const event = (o: Partial<ActivityEvent>): ActivityEvent => ({
    id: '1',
    t: '',
    by: v.me,
    type: '',
    page: 'house',
    ...o,
  });
  const say = (type: string, o: Partial<ActivityEvent>) => feature.activity?.[type]?.(event(o), v);
  const rent = { data: { id: 'rent' } };
  expect(say('reminder.create', rent)).toBe('added the reminder “Pay the rent” to “House”');
  expect(say('reminder.create', { data: { id: 'auto:renewal' } })).toBe(
    'got the automatic reminder “Policy renewal” for “House”',
  );
  expect(say('reminder.done', { ...rent, title: 'Old name' })).toBe(
    'marked the reminder “Pay the rent” of “Old name” as done',
  );
  expect(say('reminder.remove', rent)).toBe('removed a reminder from “House”');
  const secret = { page: 'code', data: { id: 'secret' } };
  expect(say('reminder.create', secret)).toBe('added a reminder to a record');
  expect(say('reminder.done', secret)).toBe('marked a reminder of a record as done');
});
