import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { FakeUser } from '@deedbox/fake-google';
import type { DeviceOptions } from '../../test/device.ts';
import { seedVault } from '../../test/seed.ts';
import type { World } from '../../test/world.ts';
import { world } from '../../test/world.ts';
import type { App } from '../app.ts';
import { GoogleError } from '../google/http.ts';
import type { Reminder } from '../vault/formats.ts';
import { renameHousehold } from '../household/rename.ts';
import { openVault } from '../vault/open.ts';
import type { OpenVault, VaultRef } from '../vault/open.ts';
import { archivePage, editPage, trashPage } from '../vault/ops/pages.ts';
import { prefsOf } from '../vault/privateStore.ts';
import { updateAutoReminders } from './autoJob.ts';
import {
  householdsWithCalendar,
  leftCalendars,
  mirrorReminders,
  removeCalendar,
  setOffer,
  turnOnCalendar,
} from './calendar.ts';
import { calendarOf, offerOf } from './calendar/state.ts';

const REMINDER: Reminder = {
  title: 'Renew the insurance',
  due: '2027-05-14',
  notify: ['P7D', 'P0D'],
  repeat: 'NONE',
  notes: '',
  auto: null,
};
const PAGES = [{ type: 'insurance.home', title: 'Home insurance', id: 'home' }];

let w: World;
let ann: FakeUser;
let ref: VaultRef;
/** The requests of every device to Calendar, as method and path. */
let sent: string[];

beforeEach(async () => {
  w = world();
  ann = w.person('ann');
  ref = await seedVault(w.google, ann, { name: 'Rivers', pages: PAGES });
  sent = [];
  vi.spyOn(console, 'warn').mockImplementation(() => {});
});

/** A device of its own, where Google has given the permission. */
async function device(user = ann, o: Partial<DeviceOptions> = {}): Promise<OpenVault> {
  const app = await w.app(user, {
    ...o,
    async before(r) {
      const { pathname } = new URL(r.url);
      const [, path] = pathname.split('/calendar/v3/');
      if (path !== undefined)
        sent.push(`${r.method} ${path.replace(/^(calendars)\/[^/]+/, '$1/*')}`);
      await o.before?.(r);
    },
  });
  await app.auth.requestScope('calendar');
  return openVault(app, ref);
}

const setReminder = (v: OpenVault, change: Partial<Reminder> = {}, id = 'r1', pageId = 'home') =>
  editPage(v, pageId, (e) => e.reminder(id, { ...REMINDER, ...change })).then(() => v.docs.flush());

const mirror = (v: OpenVault, signal = new AbortController().signal) =>
  mirrorReminders(v, signal, 'https://app.example/');

const calendars = (user = ann) => w.google.calendars(user);
const events = (user = ann) => calendars(user)[0]?.events ?? [];
const writes = () => sent.filter((line) => !line.startsWith('GET'));
const titles = (user = ann) => events(user).map(({ body }) => body['summary']);

/** Another device that starts once Drive has the preferences that `v` has changed. */
async function nextDevice({ app }: Pick<OpenVault, 'app'>): Promise<App> {
  await vi.waitFor(async () => {
    const waiting = (await app.cache.outbox('private')).filter((entry) => !entry.uploadedAt);
    expect(waiting).toEqual([]);
  });
  return w.app(ann);
}

/** Google Calendar as the person uses it. */
async function byHand(method: string, path = '', json?: object): Promise<void> {
  const call = w.google.fetchFor(ann, ['calendar']);
  const id = encodeURIComponent(calendars()[0]?.id ?? '');
  const answer = await call(`https://www.googleapis.com/calendar/v3/calendars/${id}${path}`, {
    method,
    ...(json && {
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(json),
    }),
  });
  expect(answer.ok).toBe(true);
}

/** On, with one reminder that has arrived. */
async function mirrored(o: Partial<DeviceOptions> = {}): Promise<OpenVault> {
  const v = await device(ann, o);
  await setReminder(v);
  expect(await turnOnCalendar(v)).toBe(true);
  await mirror(v);
  expect(titles()).toEqual(['Renew the insurance']);
  sent = [];
  return v;
}

describe('turning it on', () => {
  it('makes one calendar in the name of the household, and the ID is kept', async () => {
    const v = await device();
    await setOffer(v.app, v.id, 'gone');
    expect(await turnOnCalendar(v)).toBe(true);
    const [calendar] = calendars();
    expect(calendar).toMatchObject({
      summary: 'Rivers reminders',
      timeZone: new Intl.DateTimeFormat().resolvedOptions().timeZone,
    });
    const prefs = await prefsOf(await nextDevice(v)).load();
    expect(calendarOf(prefs, v.id)).toBe(calendar?.id);
    expect(offerOf(prefs, v.id)).toBeNull();
  });

  it('uses the calendar that another device has made in the meantime', async () => {
    const phone = await device();
    const laptop = await device();
    await prefsOf(laptop.app).load();
    await turnOnCalendar(phone);
    await nextDevice(phone);
    await turnOnCalendar(laptop);
    expect(calendars()).toHaveLength(1);
  });

  it('makes nothing without the permission', async () => {
    const app = await w.app(ann);
    const v = await openVault(app, ref);
    vi.spyOn(app.auth, 'requestScope').mockResolvedValue(false);
    expect(await turnOnCalendar(v)).toBe(false);
    expect(calendars()).toEqual([]);
  });

  it('is the only way: the job alone does nothing', async () => {
    const v = await device();
    await setReminder(v);
    await mirror(v);
    expect(calendars()).toEqual([]);
    expect(sent).toEqual([]);
  });
});

describe('the reminders', () => {
  it('arrive once, and a run without a change asks Google nothing', async () => {
    const v = await mirrored();
    await mirror(v);
    expect(sent).toEqual([]);
  });

  it('follow a change of the date', async () => {
    const v = await mirrored();
    await setReminder(v, { due: '2027-06-01' });
    await mirror(v);
    expect(events()).toHaveLength(1);
    expect(events()[0]?.body).toMatchObject({
      start: { date: '2027-06-01' },
      end: { date: '2027-06-02' },
    });
    expect(writes()).toHaveLength(1);
  });

  it('start and stop repeating', async () => {
    const v = await mirrored();
    await setReminder(v, { repeat: 'YEARLY' });
    await mirror(v);
    expect(events()[0]?.body['recurrence']).toEqual(['RRULE:FREQ=YEARLY']);
    await setReminder(v);
    await mirror(v);
    expect(events()).toHaveLength(1);
    expect(events()[0]?.body).not.toHaveProperty('recurrence');
  });

  it('go when they are done, and a series goes on after the day that is done', async () => {
    const v = await mirrored();
    await setReminder(v, { title: 'Pay', repeat: 'MONTHLY', due: '2027-01-31' }, 'r2');
    await editPage(v, 'home', (e) => {
      e.reminderState('r1', { doneThrough: '2027-05-14' });
      e.reminderState('r2', { doneThrough: '2027-01-31' });
    });
    await v.docs.flush();
    await mirror(v);
    expect(titles()).toEqual(['Pay']);
    expect(events()[0]?.body['start']).toEqual({ date: '2027-02-28' });
  });

  it.each([
    ['removed', (v: OpenVault) => editPage(v, 'home', (e) => e.reminder('r1', null))],
    ['archived with their record', (v: OpenVault) => archivePage(v, 'home', true)],
    ['deleted with their record', (v: OpenVault) => trashPage(v, 'home')],
  ])('go when they are %s', async (_, change) => {
    const v = await mirrored();
    await change(v);
    await v.docs.flush();
    await mirror(v);
    expect(events()).toEqual([]);
  });

  it('come back at the next open when somebody has deleted them in Google Calendar', async () => {
    await mirrored();
    await byHand('DELETE', `/events/${events()[0]?.id}`);
    expect(events()).toEqual([]);
    // The ID is still taken there, so an insert is answered with 409.
    await mirror(await device());
    expect(titles()).toEqual(['Renew the insurance']);
    expect(writes().map((line) => line.split(' ')[0])).toEqual(['POST', 'PATCH']);
  });

  it('come back when they are open again after they were done', async () => {
    const v = await mirrored();
    const done = async (doneThrough: string | null) => {
      await editPage(v, 'home', (e) => e.reminderState('r1', { doneThrough }));
      await v.docs.flush();
      await mirror(v);
    };
    await done('2027-05-14');
    expect(events()).toEqual([]);
    await done(null);
    expect(titles()).toEqual(['Renew the insurance']);
  });

  it('leave alone what the person has put into the calendar', async () => {
    const v = await mirrored();
    await byHand('POST', '/events', {
      summary: 'Dentist',
      start: { date: '2027-05-01' },
      end: { date: '2027-05-02' },
    });
    await editPage(v, 'home', (e) => e.reminder('r1', null));
    await v.docs.flush();
    await mirror(v);
    expect(titles()).toEqual(['Dentist']);
  });

  it('are the same events for a second device, which also gets what is new', async () => {
    const phone = await mirrored();
    const laptop = await device();
    await mirror(laptop);
    expect(writes()).toEqual([]);
    await setReminder(phone, { title: 'Read the meter' }, 'r2');
    // This one has not heard of it yet when it sends its own.
    await setReminder(laptop, { title: 'Pay the premium' }, 'r3');
    await mirror(phone);
    await mirror(laptop);
    expect(new Set(titles())).toEqual(
      new Set(['Pay the premium', 'Read the meter', 'Renew the insurance']),
    );
    expect(events()).toHaveLength(3);
    expect(writes().filter((line) => line.startsWith('DELETE'))).toEqual([]);
  });

  it('stay while Drive cannot tell whether this device knows all of them', async () => {
    const phone = await mirrored();
    let isDown = false;
    const laptop = await device(ann, {
      before: (r) => {
        if (isDown && r.url.includes('/drive/v3/changes')) throw new TypeError('fetch failed');
      },
    });
    await setReminder(phone, { title: 'Read the meter' }, 'r2');
    await mirror(phone);
    sent = [];
    isDown = true;
    const work = mirror(laptop).catch((error: unknown) => error);
    await w.clock.advance(600_000);
    expect(await work).toBeInstanceOf(Error);
    expect(events()).toHaveLength(2);
    expect(writes()).toEqual([]);
  });

  it('reach a second person in a calendar of their own, and only once they turn it on', async () => {
    ref = await seedVault(w.google, ann, { name: 'Rivers', pages: PAGES }, { as: 'full' });
    const mine = await device();
    await setReminder(mine);
    await turnOnCalendar(mine);
    await mirror(mine);
    const olive = w.google.user('owner@example.com');
    const theirs = await device(olive);
    await mirror(theirs);
    expect(calendars(olive)).toEqual([]);
    await turnOnCalendar(theirs);
    await mirror(theirs);
    expect(titles(olive)).toEqual(['Renew the insurance']);
    expect(titles()).toEqual(['Renew the insurance']);
    expect(calendars(olive)[0]?.id).not.toBe(calendars()[0]?.id);
  });

  it('arrive in full from several pages of a long list, and after Google asked to slow down', async () => {
    const v = await mirrored();
    await editPage(v, 'home', (e) => {
      for (let i = 0; i < 5; i++) e.reminder(`more${i}`, { ...REMINDER, title: `More ${i}` });
    });
    await v.docs.flush();
    w.google.fail(
      (r) => r.method === 'POST' && r.url.includes('/events'),
      Response.json(
        { error: { code: 403, errors: [{ reason: 'rateLimitExceeded' }], message: 'Slow' } },
        { status: 403 },
      ),
    );
    const work = mirror(v);
    await w.clock.advance(60_000);
    await work;
    expect(events()).toHaveLength(6);

    // Every event of a long calendar is known, also those of the second page.
    const page = events().slice(0, 1);
    w.google.fail(
      (r) => r.method === 'GET' && /\/events\?/.test(r.url) && !r.url.includes('pageToken'),
      Response.json({
        items: page.map(({ id, body }) => ({ ...body, id, status: 'confirmed' })),
        nextPageToken: 'none',
      }),
    );
    w.google.fail(
      (r) => r.url.includes('pageToken=none'),
      Response.json({
        items: events()
          .slice(1)
          .map(({ id, body }) => ({ ...body, id, status: 'confirmed' })),
      }),
    );
    sent = [];
    await mirror(await device());
    expect(sent.filter((line) => line.includes('/events'))).toHaveLength(2);
    expect(writes()).toEqual([]);
  });

  it('stop halfway when the household is closed, and the next run brings the rest', async () => {
    const v = await mirrored();
    await setReminder(v, { title: 'Read the meter' }, 'r2');
    const stopped = new AbortController();
    stopped.abort();
    await expect(mirror(v, stopped.signal)).rejects.toThrow(/abort/i);
    expect(events()).toHaveLength(1);
    await mirror(v);
    expect(events()).toHaveLength(2);
  });
});

it('follows a new name of the household once, whichever device sees it', async () => {
  const v = await mirrored();
  await renameHousehold(v, 'Hill');
  await v.docs.flush();
  await mirror(v);
  expect(calendars()[0]?.summary).toBe('Hill reminders');
  await mirror(v);
  await mirror(await device());
  expect(writes()).toEqual(['PATCH calendars/*']);
});

describe('a calendar that is gone from Google', () => {
  it('turns it off and asks, and makes no other by itself', async () => {
    const v = await mirrored();
    await byHand('DELETE');
    await setReminder(v, { due: '2027-06-01' });
    await mirror(v);
    const prefs = await prefsOf(await nextDevice(v)).load();
    expect(calendarOf(prefs, v.id)).toBeNull();
    expect(offerOf(prefs, v.id)).toBe('gone');
    await mirror(v);
    expect(calendars()).toEqual([]);

    await turnOnCalendar(v);
    await mirror(v);
    expect(titles()).toEqual(['Renew the insurance']);
  });

  it('is not the new one that another device has made meanwhile', async () => {
    const laptop = await w.app(ann);
    let isAsked = false;
    const v = await mirrored({
      async before({ url }) {
        if (!isAsked || !url.includes('/calendar/v3/')) return;
        isAsked = false;
        await prefsOf(laptop).edit((e) => e.set(['calendars', ref.id], 'new'));
        await nextDevice({ app: laptop });
      },
    });
    await byHand('DELETE');
    await setReminder(v, { due: '2027-06-01' });
    isAsked = true;
    await mirror(v);
    const prefs = await prefsOf(await nextDevice(v)).load();
    expect(calendarOf(prefs, v.id)).toBe('new');
    expect(offerOf(prefs, v.id)).toBeNull();
  });

  it('is not one whose event was deleted while it was changed', async () => {
    const v = await mirrored();
    await setReminder(v, { due: '2027-06-01' });
    w.google.fail((r) => r.method === 'PATCH', new Response('', { status: 404 }));
    await expect(mirror(v)).rejects.toBeInstanceOf(GoogleError);
    expect(calendarOf(await prefsOf(v.app).load(), v.id)).not.toBeNull();
    await mirror(v);
    expect(events()[0]?.body['start']).toEqual({ date: '2027-06-01' });
  });
});

it('has one event for a date in a record, from whichever device it is entered', async () => {
  const laptop = await device();
  await turnOnCalendar(laptop);
  const phone = await device();
  const setDate = async (v: OpenVault, date: string | null) => {
    await editPage(v, 'home', (e) => e.field('renewalDate', date));
    await v.docs.flush();
  };
  const jobs = async (...all: OpenVault[]) => {
    for (const v of all) {
      await v.feed.poll();
      await updateAutoReminders(v, new AbortController().signal);
      await mirror(v);
      await v.docs.flush();
    }
  };
  await setDate(laptop, '2027-04-12');
  await jobs(laptop, phone, laptop);
  expect(calendars()).toHaveLength(1);
  expect(events().map(({ body }) => body['start'])).toEqual([{ date: '2027-04-12' }]);
  await setDate(phone, '2027-05-14');
  await jobs(phone, laptop, phone);
  expect(events().map(({ body }) => body['start'])).toEqual([{ date: '2027-05-14' }]);
  await setDate(laptop, null);
  await jobs(laptop, phone);
  expect(events()).toEqual([]);
});

it('knows the households that a person has a calendar for', async () => {
  const v = await device();
  expect(await householdsWithCalendar(v.app)).toEqual([]);
  await turnOnCalendar(v);
  // This device has not heard of it.
  expect(await householdsWithCalendar(await nextDevice(v))).toEqual([v.id]);
  await removeCalendar(v.app, v.id);
  expect(await householdsWithCalendar(await nextDevice(v))).toEqual([]);
});

describe('removeCalendar', () => {
  const entry = async (app: App) => calendarOf(await prefsOf(app).load(), ref.id);

  it('deletes the calendar with its events, then forgets it', async () => {
    const v = await mirrored();
    expect(await removeCalendar(v.app, v.id)).toBe(true);
    expect(calendars()).toEqual([]);
    expect(await entry(v.app)).toBeNull();
    // Off is off, and not a calendar that somebody has deleted.
    await setReminder(v, { due: '2027-06-01' });
    await mirror(v);
    expect(offerOf(prefsOf(v.app).value.peek(), v.id)).toBeNull();
    expect(calendars()).toEqual([]);
  });

  it.each([404, 410])('forgets one that is gone already (%s)', async (status) => {
    const v = await mirrored();
    w.google.fail(
      (r) => r.method === 'DELETE' && r.url.includes('/calendar/v3/'),
      new Response('', { status }),
    );
    expect(await removeCalendar(v.app, v.id)).toBe(true);
    expect(await entry(v.app)).toBeNull();
  });

  it('keeps the entry while the delete fails, because nothing else can find the calendar', async () => {
    const v = await mirrored();
    w.google.fail(
      (r) => r.method === 'DELETE' && r.url.includes('/calendar/v3/'),
      new Response('', { status: 400 }),
    );
    expect(await removeCalendar(v.app, v.id)).toBe(false);
    expect(await entry(v.app)).toBe(calendars()[0]?.id);
    expect(await removeCalendar(v.app, v.id)).toBe(true);
    expect(calendars()).toEqual([]);
  });

  it('has nothing to do for somebody who never turned it on', async () => {
    const v = await device();
    expect(await removeCalendar(v.app, v.id)).toBe(true);
    expect(sent).toEqual([]);
  });

  it('waits for a run on another tab, which cannot bring events back', async () => {
    const v = await mirrored();
    await setReminder(v, { title: 'Read the meter' }, 'r2');
    const work = mirror(v);
    expect(await removeCalendar(v.app, v.id)).toBe(true);
    await work;
    expect(calendars()).toEqual([]);
    expect(await entry(v.app)).toBeNull();
  });
});

describe('leftCalendars', () => {
  it('has none while the person has full access', async () => {
    const v = await mirrored();
    expect(await leftCalendars(v.app)).toEqual([]);
  });

  it('finds the calendar of a household in the trash', async () => {
    const v = await mirrored();
    v.feed.stop();
    await v.app.drive.update(ref.id, { trashed: true });
    const app = await nextDevice(v);
    expect(await leftCalendars(app)).toEqual([{ vaultId: ref.id, name: 'Rivers' }]);
  });

  it.each(['ended', 'was narrowed to looking'])('finds it when the access %s', async (how) => {
    ref = await seedVault(w.google, ann, { name: 'Rivers', pages: PAGES }, { as: 'full' });
    const v = await device();
    await turnOnCalendar(v);
    v.feed.stop();
    expect(await leftCalendars(v.app)).toEqual([]);
    const owner = await w.app(w.google.user('owner@example.com'));
    const permissions = await owner.drive.permissions.list(ref.id);
    const mine = permissions.find(({ emailAddress }) => emailAddress === ann.email);
    if (how === 'ended') await owner.drive.permissions.delete(ref.id, mine?.id ?? '');
    else await owner.drive.permissions.update(ref.id, mine?.id ?? '', { role: 'reader' });
    expect(await leftCalendars(await nextDevice(v))).toMatchObject([{ vaultId: ref.id }]);
  });

  it('claims nothing when Drive cannot be asked', async () => {
    const v = await mirrored();
    const app = await w.app(ann, {
      before: (r) => {
        if (r.url.includes(`/drive/v3/files/${ref.id}`)) throw new TypeError('fetch failed');
      },
    });
    v.feed.stop();
    const work = leftCalendars(app).catch((error: unknown) => error);
    await w.clock.advance(600_000);
    expect(await work).toBeInstanceOf(Error);
  });
});
