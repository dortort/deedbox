import type { FakeUser } from '@deedbox/fake-google';
import { beforeEach, describe, expect, it } from 'vitest';
import { seedVault } from '../../test/seed.ts';
import type { SeedRole } from '../../test/seed.ts';
import { world } from '../../test/world.ts';
import type { World } from '../../test/world.ts';
import { updateAutoReminders } from '../reminders/autoJob.ts';
import type { ScoreDoc } from '../vault/formats.ts';
import { missingDocuments } from '../vault/missing.ts';
import type { Page } from '../vault/model.ts';
import type { OpenVault, VaultRef } from '../vault/open.ts';
import { uploadTo } from '../vault/ops/files.ts';
import { createPage, editPage, trashPage } from '../vault/ops/pages.ts';
import {
  answer,
  answersOf,
  hide,
  historyOf,
  isHidden,
  scoreOf,
  showAgain,
  snapshotsOf,
} from './household.ts';
import { keepSnapshot } from './snapshot.ts';

const DAY = 86_400_000;
const PATH = 'Home/_system/score.json';

let w: World;
let ann: FakeUser;
let ref: VaultRef;
let v: OpenVault;

async function open(pages = [{ type: 'family.person', title: 'Ann', id: 'ann' }], as?: SeedRole) {
  ref = await seedVault(w.google, ann, { name: 'Home', pages }, as && { as });
  v = await w.open(ann, ref);
}
beforeEach(() => {
  w = world();
  ann = w.person('ann');
});

/** Whether an item of the score is done. */
const isDone = (id: string) =>
  scoreOf(v)
    .areas.flatMap(({ items }) => items)
    .find(({ item }) => item.id === id)?.done;

const stored = () => Object.entries(w.json<ScoreDoc>(PATH).snapshots ?? {});
/** The token is good for an hour, so a new day begins with a new sign-in. */
async function pass(ms: number, ...devices: OpenVault[]) {
  await w.clock.advance(ms);
  for (const one of devices) {
    await one.app.auth.renew();
    await one.docs.flush();
    await one.feed.poll();
  }
}

describe('the history of the score', () => {
  it('two devices keep one score a day between them, and only when it is a new one', async () => {
    await open();
    const phone = await w.open(ann, ref);
    await Promise.all([keepSnapshot(v), keepSnapshot(phone)]);
    await pass(2 * 60_000);
    expect(stored()).toHaveLength(1);
    const [[date, first] = []] = stored();
    expect(date).toBe(new Date(w.clock.now()).toISOString().slice(0, 10));
    expect(first?.v?.score).toBe(scoreOf(v).score);
    expect(first?.v?.areas).toMatchObject({ people: 20, money: 0 });

    await createPage(v, { type: 'finance.checking', title: 'Joint account' });
    await pass(2 * 60_000, v, phone);
    expect(scoreOf(phone).score).toBeGreaterThan(first?.v?.score ?? 0);
    await Promise.all([keepSnapshot(v), keepSnapshot(phone)]);
    await pass(2 * 60_000);
    expect(stored()).toEqual([[date, first]]);

    await pass(DAY, v, phone);
    await Promise.all([keepSnapshot(phone), keepSnapshot(v)]);
    await pass(2 * 60_000, v, phone);
    expect(snapshotsOf(phone).map(({ score }) => score)).toEqual([
      first?.v?.score,
      scoreOf(v).score,
    ]);

    await pass(DAY, v, phone);
    await Promise.all([keepSnapshot(phone), keepSnapshot(v)]);
    await pass(2 * 60_000);
    expect(stored()).toHaveLength(2);
  });

  it('of today is not replaced by a device that opens with an old copy', async () => {
    await open();
    await keepSnapshot(v);
    const name = 'phone';
    const old = await w.open(ann, ref, { name });
    await createPage(old, { type: 'contacts.person', title: 'Bea' });
    await old.docs.flush();
    old.feed.stop();
    const ofPhone = scoreOf(old).score;

    await pass(DAY, v);
    await createPage(v, { type: 'finance.checking', title: 'Joint account' });
    await v.docs.flush();
    await keepSnapshot(v);
    await v.docs.flush();
    const kept = scoreOf(v).score;
    expect(kept).toBeGreaterThan(ofPhone);

    await w.clock.advance(10 * 60_000);
    const phone = await w.open(ann, ref, { name });
    expect(scoreOf(phone).score).toBe(ofPhone);
    await keepSnapshot(phone);
    await pass(2 * 60_000, phone);
    expect(snapshotsOf(phone).at(-1)?.score).toBe(kept);
  });

  it('begins with the first record, and can go down', async () => {
    await open([]);
    await keepSnapshot(v);
    expect(snapshotsOf(v)).toEqual([]);
    const page = await createPage(v, { type: 'contacts.person', title: 'Bea' });
    await keepSnapshot(v);
    expect(snapshotsOf(v)).toHaveLength(1);
    await trashPage(v, page);
    await pass(DAY, v);
    await keepSnapshot(v);
    expect(snapshotsOf(v).map(({ score }) => score)).toEqual([2, 0]);
    await answer(v, 'two-step', 'yes');
    // Of today it shows what is true now, not what was kept this morning.
    expect(historyOf(v, scoreOf(v)).map(({ score }) => score)).toEqual([2, 2]);
  });

  it('is not written while this device is behind', async () => {
    await open();
    w.google.fail(() => true, 'network', 99);
    await v.feed.poll();
    expect(v.editable.value).toBe(false);
    await keepSnapshot(v);
    expect(snapshotsOf(v)).toEqual([]);
  });
});

it('counts the reminder that a date brings with it, until it is muted', async () => {
  await open([{ type: 'insurance.home', title: 'Home insurance', id: 'home' }]);
  await editPage(v, 'home', (e) => e.field('renewalDate', '2027-04-12'));
  expect(isDone('renewal-reminder')).toBe(0);
  await updateAutoReminders(v, new AbortController().signal);
  expect(isDone('renewal-reminder')).toBe(1);
  await editPage(v, 'home', (e) => e.reminderState('auto:renewal', { muted: true }));
  expect(isDone('renewal-reminder')).toBe(0);
});

it('does not take the record of the household reminders for a letter to the family', async () => {
  await open();
  // As the reminders make it for one that is not about any record.
  const id = await createPage(v, { type: 'resources.instructions', title: 'Household reminders' });
  const reminder = {
    due: '2027-04-12',
    notify: [],
    notes: '',
    repeat: 'NONE' as const,
    auto: null,
  };
  await editPage(v, id, (e) => e.reminder('r1', { ...reminder, title: 'Test the smoke alarms' }));
  expect(isDone('letter')).toBe(0);
  await editPage(v, id, (e) => e.notes('The spare key is with Lena.'));
  expect(isDone('letter')).toBe(1);
});

it('counts a letter once there is a document in its record', async () => {
  await open([]);
  const pageId = await createPage(v, { type: 'resources.letter', title: 'To Ann' });
  expect(isDone('letter')).toBe(0);
  await uploadTo(v, { to: 'page', pageId }, new File(['Dear Ann'], 'Letter.md'), {
    source: 'letter',
  });
  expect(isDone('letter')).toBe(1);
});

it('forgets a document that somebody has deleted in Google Drive', async () => {
  await open([{ type: 'insurance.home', title: 'Harbour', id: 'home' }]);
  const file = new File(['policy'], 'Policy.pdf', { type: 'application/pdf' });
  const empty = scoreOf(v).score;
  const missing = () =>
    missingDocuments(v, v.model.pages.value.get('home') as Page).map(({ id }) => id);
  const before = missing();
  const id = await uploadTo(v, { to: 'page', pageId: 'home' }, file, { source: 'upload' });
  await editPage(v, 'home', (e) => e.file(id, { docType: 'insurance.policy' }));
  expect(missing()).not.toContain('insurance.policy');
  expect(scoreOf(v).score).toBeGreaterThan(empty);
  await v.app.drive.update(id, { trashed: true });
  await v.feed.poll();
  expect(missing()).toEqual(before);
  expect(scoreOf(v).score).toBe(empty);
});

describe('answers and hidden suggestions', () => {
  it('belong to the household', async () => {
    await open();
    expect(answersOf(v)).toEqual({});
    const before = scoreOf(v).score;
    await answer(v, 'vehicle', 'no');
    await answer(v, 'two-step', 'yes');
    expect(answersOf(v)).toEqual({ vehicle: 'no', 'two-step': 'yes' });
    expect(scoreOf(v).score).toBe(before + 2);

    await hide(v, 'will');
    expect(isHidden(v, 'will')).toBe(true);
    expect(scoreOf(v).score).toBe(before + 2);
    await pass(5000);
    const phone = await w.open(ann, ref);
    expect(answersOf(phone)).toEqual(answersOf(v));
    expect(isHidden(phone, 'will')).toBe(true);
    await showAgain(phone, 'will');
    expect(isHidden(phone, 'will')).toBe(false);
  });

  it('a partial member can neither answer nor keep a score', async () => {
    await open(undefined, 'partial-edit');
    await expect(answer(v, 'vehicle', 'no')).rejects.toMatchObject({ kind: 'no-access' });
    await expect(hide(v, 'will')).rejects.toMatchObject({ kind: 'no-access' });
    await keepSnapshot(v);
    expect(snapshotsOf(v)).toEqual([]);
  });
});
