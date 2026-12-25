import type { FakeUser } from '@deedbox/fake-google';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { lockFields } from '../../../test/lockedFields.ts';
import { readPdf } from '../../../test/pdf.ts';
import { seedVault } from '../../../test/seed.ts';
import type { SeedRole } from '../../../test/seed.ts';
import { world } from '../../../test/world.ts';
import type { World } from '../../../test/world.ts';
import { panelsFor } from '../../features.ts';
import { designeeOf, reviewIsDue } from '../../legacy/designee.ts';
import { makeKit } from '../../legacy/kit.ts';
import { openReminders } from '../../reminders/open.ts';
import { live } from '../../sync/registers.ts';
import { fieldLock, readField, requestUnlock } from '../../vault/fieldLock.ts';
import { unlock } from '../../vault/fieldLockSetup.ts';
import type { OpenVault } from '../../vault/open.ts';
import { editPage } from '../../vault/ops/pages.ts';
import feature from './feature.ts';
import { confirmSetup, name, remove } from './setup.ts';

vi.mock('../../pdf/fonts.ts', () => import('../../../test/pdf.ts'));
vi.mock('../../pdf/draw.ts', () => import('../../../test/pdf.ts'));

const PASSPHRASE = 'heron under the harbour roof';
const YEAR = 365 * 86_400_000;
const cleo = { name: 'Cleo Rivers', email: 'cleo@example.com', pageId: 'cleo' };
const pages = [
  { id: 'cleo', type: 'family.person', title: 'Cleo Rivers' },
  { id: 'dana', type: 'contacts.person', title: 'Dana Lee' },
];

let w: World;
let ann: FakeUser;
beforeEach(() => {
  w = world();
  ann = w.person('ann');
});
afterEach(() => {
  fieldLock.value = null;
  requestUnlock.value = null;
  vi.unstubAllGlobals();
});
const open = async (as?: SeedRole) =>
  w.open(ann, await seedVault(w.google, ann, { name: 'Home', pages }, as && { as }));

const pageOf = (v: OpenVault, id: string) => {
  const page = v.model.pages.value.get(id);
  if (!page) throw new Error('no page');
  return page;
};
const remindersOn = (v: OpenVault, id: string) =>
  openReminders(pageOf(v, id)).map(({ next, reminder }) => [next, reminder.repeat]);
const cardShows = (vault: OpenVault) => panelsFor('home.card', { vault }, [feature]).length > 0;

describe('the yearly review', () => {
  it('is due after 12 months, on Home and here, until the setup is confirmed again', async () => {
    const v = await open();
    await name(v, cleo);
    await confirmSetup(v, 6);
    expect(cardShows(v)).toBe(false);
    await w.clock.advance(YEAR);
    expect(cardShows(v)).toBe(true);
    expect(reviewIsDue(v)).toBe(true);
    await confirmSetup(v, 6);
    expect(cardShows(v)).toBe(false);
    expect(reviewIsDue(v)).toBe(false);
  });

  it('is an ordinary yearly reminder on the record of the person, and only one', async () => {
    const v = await open();
    await name(v, cleo);
    expect(remindersOn(v, 'cleo')).toEqual([]);
    await confirmSetup(v, 6);
    expect(remindersOn(v, 'cleo')).toEqual([['2028-01-01', 'YEARLY']]);
    const [id = ''] = Object.keys(live(pageOf(v, 'cleo').doc.reminders));
    const mine = pageOf(v, 'cleo').doc.reminders[id]?.v;
    if (mine) await editPage(v, 'cleo', (e) => e.reminder(id, { ...mine, title: 'My words' }));
    await w.clock.advance(YEAR);
    await confirmSetup(v, 6);
    expect(remindersOn(v, 'cleo')).toEqual([['2029-01-01', 'YEARLY']]);
    expect(pageOf(v, 'cleo').doc.reminders[id]?.v?.title).toBe('My words');
  });

  it('moves with the record, and goes with the arrangement', async () => {
    const v = await open();
    await name(v, cleo);
    await confirmSetup(v, 6);
    await name(v, { ...cleo, pageId: 'dana' });
    expect(remindersOn(v, 'cleo')).toEqual([]);
    expect(remindersOn(v, 'dana')).toEqual([['2028-01-01', 'YEARLY']]);
    // Another person: nothing is set up for them.
    await name(v, { name: 'Dana Lee', email: 'dana@example.com', pageId: 'dana' });
    expect(remindersOn(v, 'dana')).toEqual([]);
    await confirmSetup(v, 6);
    await remove(v);
    expect(remindersOn(v, 'dana')).toEqual([]);
    expect(designeeOf(v)).toBeNull();
  });

  it('needs no record', async () => {
    const v = await open();
    await name(v, { ...cleo, pageId: null });
    await confirmSetup(v, 3);
    expect(designeeOf(v)?.agreement).toMatchObject({ waitMonths: 3 });
    expect(remindersOn(v, 'cleo')).toEqual([]);
  });
});

it('forgets the kit when Google waits for another time than it says', async () => {
  const v = await open();
  const { agree } = await import('../../legacy/designee.ts');
  await name(v, cleo);
  const kitPrintedAt = '2027-01-01T00:00:00.000Z';
  await agree(v, () => ({ kitPrintedAt }));
  await confirmSetup(v, 6);
  await confirmSetup(v, 6);
  expect(designeeOf(v)?.agreement.kitPrintedAt).toBe(kitPrintedAt);
  await confirmSetup(v, 12);
  expect(designeeOf(v)?.agreement.kitPrintedAt).toBeNull();
});

describe('with locked fields', () => {
  const asked = vi.fn(async () => false);
  const passport = (v: OpenVault) => readField(pageOf(v, 'cleo'), 'passportNumber').state;
  const withLocks = async () => {
    const fields = { email: cleo.email, passportNumber: '533380006' };
    const person = { id: 'cleo', type: 'family.person', title: 'Cleo Rivers', fields };
    const v = await w.open(ann, await seedVault(w.google, ann, { name: 'Home', pages: [person] }));
    await lockFields(w, v, PASSPHRASE);
    asked.mockClear();
    requestUnlock.value = asked;
    return v;
  };

  it('names somebody and confirms the setup without the key', async () => {
    const v = await withLocks();
    await name(v, cleo);
    await confirmSetup(v, 6);
    expect(remindersOn(v, 'cleo')).toEqual([['2028-01-01', 'YEARLY']]);
    expect(passport(v)).toBe('locked');
    expect(asked).not.toHaveBeenCalled();
  });

  it.each(['locked', 'value'])(
    'leaves details out of the kit when they read as %s',
    async (state) => {
      vi.stubGlobal('document', { baseURI: 'https://deedbox.test/app/' });
      const v = await withLocks();
      await name(v, cleo);
      if (state === 'value') {
        await unlock(v, { passphrase: PASSPHRASE }, new AbortController().signal);
      }
      await expect.poll(() => passport(v)).toBe(state);
      await makeKit(v, { sensitive: true });
      const saved = w.file('Home/Family summary.pdf')?.content ?? new Uint8Array();
      const { pages: summary } = await readPdf(new Blob([saved] as BlobPart[]));
      const text = summary
        .map((one) => one.text)
        .join(' ')
        .replaceAll(/\s+/g, ' ');
      expect(text).toMatch(/Passport number Locked/);
      expect(text).not.toContain('533380006');
      expect(asked).not.toHaveBeenCalled();
    },
  );
});

it('tells the history what was done, without a name', async () => {
  const v = await open();
  const log = vi.spyOn(v, 'log');
  await name(v, cleo);
  await confirmSetup(v, 6);
  await remove(v);
  const text = feature.activity?.['member.legacy'];
  const events = log.mock.calls.flatMap(([e]) => (e.type === 'member.legacy' ? [e] : []));
  const texts = [...events, { type: 'member.legacy', data: { step: 'new' } }].map((e) =>
    text?.({ id: '', t: '', by: '', ...e }, v),
  );
  expect(texts).toEqual([
    'named a legacy contact',
    'confirmed the setup of legacy access',
    'removed the legacy contact',
    'changed legacy access',
  ]);
});

it.each<SeedRole>(['full', 'partial-edit', 'partial-view'])('%s', async (as) => {
  const v = await open(as);
  // The shell keeps this route, and the entry that leads to it, from partial members.
  expect(feature.routes?.map(({ needs }) => needs)).toEqual(['full']);
  expect(feature.nav?.map(({ href }) => href)).toEqual(['/legacy']);
  const isFull = as === 'full';
  if (isFull) {
    await name(v, cleo);
    await confirmSetup(v, 6);
    await w.clock.advance(YEAR);
  }
  expect(reviewIsDue(v)).toBe(isFull);
  // Only the owner can do something about it.
  expect(cardShows(v)).toBe(false);
});
