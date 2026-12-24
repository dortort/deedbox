import { pageType } from '@deedbox/registry';
import type { Repeat } from '@deedbox/registry/fields.ts';
import { afterEach, describe, expect, it } from 'vitest';
import { testFieldLock } from '../../../test/fieldLock.ts';
import { fieldLock, sealValue } from '../../vault/fieldLock.ts';
import type { Register, Reminder, ReminderState } from '../../vault/formats.ts';
import type { Page } from '../../vault/model.ts';
import { eventId, isOwnEvent, recurrenceOf, wantedEvents } from './events.ts';

afterEach(() => {
  fieldLock.value = null;
});

const reg = <T>(v: T | null, extra: Partial<Register<T>> = {}) => ({
  v,
  t: '',
  by: '',
  ...extra,
});

const REMINDER: Reminder = {
  title: 'Renew',
  due: '2027-05-14',
  notify: ['P0D'],
  repeat: 'NONE',
  notes: '',
  auto: null,
};

interface Spec {
  reminder?: Partial<Reminder>;
  state?: ReminderState;
  title?: string;
  type?: string;
  category?: string;
  archived?: boolean;
  fields?: object;
  accountNumbers?: object;
}

function record(o: Spec = {}): Page {
  const doc = {
    archived: reg(o.archived ?? false),
    fields: o.fields ?? {},
    accountNumbers: o.accountNumbers ?? {},
    reminders: { r1: reg({ ...REMINDER, ...o.reminder }) },
    reminderState: o.state ? { r1: reg(o.state) } : {},
  };
  const { title = 'Passport of Anna', type = 'identity.passport', category = 'identity' } = o;
  return { id: 'anna', title, type: pageType(type) ?? null, category, doc } as unknown as Page;
}

const URL = 'https://app.example/';
const wantedFor = async (page: Page) => [...(await wantedEvents('v1', [page], URL)).values()][0];
const eventFor = async (page: Page) => (await wantedFor(page))?.event;

describe('the event ID', () => {
  it('is the same everywhere, and in the alphabet of Google Calendar', async () => {
    const id = await eventId('v1', 'anna', 'r1');
    expect(id).toBe('db2b9aa82ab541d6865e19a15fd5aa345b4ce610c1');
    expect(await eventId('v1', 'anna', 'r2')).not.toBe(id);
    expect(await eventId('v2', 'anna', 'r1')).not.toBe(id);
  });

  it('tells own events from those of the person and from single days of a series', async () => {
    const id = await eventId('v1', 'anna', 'r1');
    expect(isOwnEvent(id)).toBe(true);
    expect(isOwnEvent(`${id}_20270514`)).toBe(false);
    expect(isOwnEvent('dbq0fk1h2j3')).toBe(false);
  });
});

it.each<[string, Repeat, string[] | null]>([
  ['2027-01-31', 'NONE', null],
  ['2027-01-31', 'DAILY', ['RRULE:FREQ=DAILY']],
  ['2027-01-31', 'WEEKLY', ['RRULE:FREQ=WEEKLY']],
  ['2027-01-28', 'MONTHLY', ['RRULE:FREQ=MONTHLY']],
  ['2027-01-29', 'MONTHLY', ['RRULE:FREQ=MONTHLY;BYMONTHDAY=28,29;BYSETPOS=-1']],
  ['2027-01-30', 'MONTHLY', ['RRULE:FREQ=MONTHLY;BYMONTHDAY=28,29,30;BYSETPOS=-1']],
  ['2027-01-31', 'MONTHLY', ['RRULE:FREQ=MONTHLY;BYMONTHDAY=28,29,30,31;BYSETPOS=-1']],
  ['2027-02-28', 'YEARLY', ['RRULE:FREQ=YEARLY']],
  ['2028-02-29', 'YEARLY', ['RRULE:FREQ=YEARLY;BYMONTH=2;BYMONTHDAY=28,29;BYSETPOS=-1']],
])('from %s, %s repeats as %j', (due, repeat, rule) => {
  expect(recurrenceOf(due, repeat)).toEqual(rule);
});

describe('an event', () => {
  it('takes a whole day, blocks no time and reminds by email only', async () => {
    const event = await eventFor(record({ reminder: { notify: ['P7D', 'P0D'], notes: 'Photos' } }));
    expect(event).toMatchObject({
      summary: 'Renew',
      start: { date: '2027-05-14' },
      end: { date: '2027-05-15' },
      transparency: 'transparent',
      reminders: {
        useDefault: false,
        overrides: [
          { method: 'email', minutes: 10_080 },
          { method: 'email', minutes: 0 },
        ],
      },
    });
    expect(event).not.toHaveProperty('recurrence');
    expect(event?.description).toBe(
      'Record: Passport of Anna\n\nPhotos\n\nOpen in Deedbox: https://app.example/#/p/anna',
    );
  });

  it('of a series starts at the first day that is not done, with the rule of the first', async () => {
    const page = record({
      reminder: { due: '2027-01-31', repeat: 'MONTHLY' },
      state: { doneThrough: '2027-01-31', muted: false },
    });
    expect(await eventFor(page)).toMatchObject({
      start: { date: '2027-02-28' },
      recurrence: ['RRULE:FREQ=MONTHLY;BYMONTHDAY=28,29,30,31;BYSETPOS=-1'],
    });
  });

  it.each<[string, Spec]>([
    ['done', { state: { doneThrough: '2027-05-14', muted: false } }],
    ['muted', { state: { doneThrough: null, muted: true } }],
    ['of an archived record', { archived: true }],
    ['without a date', { reminder: { due: 'soon' } }],
  ])('is not there for a reminder that is %s', async (_, spec) => {
    expect(await eventFor(record(spec))).toBeUndefined();
  });
});

describe('the hash', () => {
  const hashOf = async (o?: Spec, url = URL) =>
    [...(await wantedEvents('v1', [record(o)], url)).values()][0]?.hash;

  it('stays while nothing has changed, also in another copy of the app', async () => {
    const first = await hashOf();
    expect(first).toMatch(/^[0-9a-f]{64}$/);
    expect(await hashOf()).toBe(first);
    expect(await hashOf({}, 'https://other.example/app/')).toBe(first);
    expect((await eventFor(record()))?.extendedProperties?.private).toEqual({ vfHash: first });
  });

  it.each<[string, Spec]>([
    ['title', { reminder: { title: 'Renew it' } }],
    ['date', { reminder: { due: '2027-05-15' } }],
    ['notice', { reminder: { notify: ['P7D'] } }],
    ['repetition', { reminder: { repeat: 'YEARLY' } }],
    ['notes', { reminder: { notes: 'Photos' } }],
    ['record title', { title: 'Passport of Ann' }],
  ])('changes with the %s', async (_, spec) => {
    expect(await hashOf(spec)).not.toBe(await hashOf());
  });
});

describe('sensitive values', () => {
  const NUMBER = '533380006';
  const texts = async (page: Page) => {
    const event = await eventFor(page);
    return `${event?.summary}\n${event?.description}`;
  };
  const copies: Spec = {
    title: `Passport ${NUMBER}`,
    reminder: {
      title: `Renew 533 380 006`,
      notes: `No. ${NUMBER}, fee from GB29 NWBK 6016 1331 9268 19`,
    },
  };

  it('do not reach the calendar, wherever somebody has copied them', async () => {
    const text = await texts(record({ ...copies, fields: { passportNumber: reg(NUMBER) } }));
    expect(text).toContain('Renew (hidden)');
    expect(text).toContain('Record: Passport (hidden)');
    expect(text).toContain('No. (hidden), fee from (hidden)');
    expect(text).not.toMatch(/533\s*380\s*006|NWBK/);
  });

  it('take the account numbers with them', async () => {
    const page = record({
      reminder: { title: 'Pay 4711-0815' },
      accountNumbers: { a1: reg('47110815') },
    });
    expect((await eventFor(page))?.summary).toBe('Pay (hidden)');
  });

  it('that are locked keep every typed text back, on every device alike', async () => {
    fieldLock.value = testFieldLock();
    const e = await sealValue('anna', 'passportNumber', 'C01X00T47');
    const sealed = (reminder: Partial<Reminder>) =>
      record({
        title: 'Passport C01X00T47',
        type: 'family.person',
        category: 'family',
        fields: { passportNumber: reg(null, { e }) },
        reminder,
      });
    const typed = sealed({ title: 'Renew C01X00T47', notes: 'Door code 4711' });
    const open = await texts(typed);
    fieldLock.value = null;
    expect(await texts(typed)).toBe(open);
    expect(open).toBe(
      'Reminder: Family member\nRecord: Family member\n\nOpen in Deedbox: https://app.example/#/p/anna',
    );
    // What Deedbox itself has written repeats nothing.
    expect(await texts(sealed({ title: 'Renew passport' }))).toMatch(/^Renew passport\n/);
  });

  it('do not get there from another record either', async () => {
    const sam = { ...record({ fields: { passportNumber: reg('C01X00T47') } }), id: 'sam' };
    const other = record({
      title: 'Clearwater C01X00T47',
      reminder: { title: 'Renew C01X00T47', notes: 'Saw C01X00T47' },
    });
    const textOf = async (...pages: Page[]) => {
      const found = [...(await wantedEvents('v1', pages, URL)).values()];
      return found.map(({ event }) => `${event.summary}\n${event.description}`).join('\n');
    };
    expect(await textOf(sam, other)).not.toContain('C01X00T47');

    fieldLock.value = testFieldLock();
    const e = await sealValue('sam', 'passportNumber', 'C01X00T47');
    sam.doc.fields['passportNumber'] = reg(null, { e });
    const open = await textOf(sam, other);
    fieldLock.value = null;
    expect(open).not.toContain('C01X00T47');
    expect(await textOf(sam, other)).toBe(open);
  });

  it('of the Passwords category say nothing at all', async () => {
    const page = record({
      type: 'passwords.router',
      category: 'passwords',
      title: 'Router Heron',
      reminder: { title: 'Change Heron', notes: 'Heron' },
    });
    expect(await texts(page)).toBe(
      'Reminder in Passwords\nOpen Deedbox to see what it is about.\n\nOpen in Deedbox: https://app.example/#/p/anna',
    );
  });
});
