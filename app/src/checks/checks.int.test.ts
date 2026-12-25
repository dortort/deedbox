import type { FakeUser } from '@deedbox/fake-google';
import { beforeEach, describe, expect, it } from 'vitest';
import type { DeviceOptions } from '../../test/device.ts';
import { world } from '../../test/world.ts';
import type { World } from '../../test/world.ts';
import type { App } from '../app.ts';
import { addDays, today } from '../core/dates.ts';
import { openCache } from '../store/cache.ts';
import calendarProbes from '../google/calendarMail.probe.ts';
import driveProbes from './files.probe.ts';
import { isForCheck, noteLaunch } from './openWith.ts';
import openWithProbes from './openWith.probe.ts';
import type { Probe } from './probe.ts';
import { report } from './report.ts';
import { createChecks, FOLDER_NAME } from './runner.ts';
import type { Checks, Row } from './runner.ts';
import sessionProbes from './session.probe.ts';
import sharedProbes from './shared.probe.ts';

const PROBES = [
  ...driveProbes,
  ...sessionProbes,
  ...sharedProbes,
  ...openWithProbes,
  ...calendarProbes,
];
const HOUR = 3_600_000;

let w: World;
let sam: FakeUser;

beforeEach(() => {
  w = world();
  sam = w.person('sam', { name: 'Sam Rivers' });
});

async function start(o: Partial<DeviceOptions> = {}, probes: readonly Probe[] = PROBES) {
  const app = await w.app(sam, o);
  const checks = createChecks(app, probes);
  await checks.load();
  return { app, checks };
}

const row = (checks: Checks, id: string): Row | undefined => checks.state.value.rows[id];
const kept = <T>(checks: Checks, id: string) => row(checks, id)?.state as T;
const folders = () => w.tree().filter((path) => path.endsWith(FOLDER_NAME));

/** The answers of the real Picker: everything that was asked for, or what `choose` leaves. */
function withPicker(app: App, user: FakeUser, choose = (ids: string[]) => ids): App {
  const pick: App['picker']['pick'] = async (r) => {
    const picked = choose(r.kind === 'grant' ? r.fileIds : []);
    w.google.grant(user, picked);
    return picked;
  };
  return { ...app, picker: { pick } };
}

describe('the automatic probes', () => {
  it('all have an answer from the fake, and the clean-up leaves nothing', async () => {
    const { checks } = await start();
    await checks.runAll();
    const outcomes = Object.fromEntries(
      Object.entries(checks.state.value.rows).map(([id, { outcome }]) => [id, outcome]),
    );
    expect(outcomes).toEqual({
      drives: 'confirmed',
      date: 'confirmed',
      upload: 'confirmed',
      history: 'confirmed',
      'keep-forever': 'refused',
    });
    expect(row(checks, 'history')?.data).toMatchObject({
      headMoves: true,
      kept: true,
      status: 403,
    });
    expect(row(checks, 'upload')?.data).toMatchObject({
      range: 'bytes=0-262143',
      partStatus: 308,
      lastStatus: 200,
    });
    expect(folders()).toHaveLength(1);

    await checks.cleanUpAll();
    expect(w.tree()).toEqual([]);
    expect([...w.google.files.values()].filter(({ space }) => space === 'drive')).toEqual([]);
    expect(checks.state.value.folderId).toBeNull();
    expect(row(checks, 'upload')).toMatchObject({ outcome: 'confirmed', left: false });
  });

  it.each([
    ['date', 'Date'],
    ['upload', 'Location'],
  ])('%s is refused when the browser hides %s', async (id, header) => {
    const { app } = await start();
    const { http } = app;
    const hiding: App = {
      ...app,
      http: {
        ...http,
        async send(r) {
          const response = await http.send(r);
          const headers = new Headers(response.headers);
          headers.delete(header);
          return new Response(response.body, { headers });
        },
      },
    };
    const checks = createChecks(hiding, PROBES);
    await checks.run(id);
    expect(row(checks, id)?.outcome).toBe('refused');
  });

  it('upload is refused when the browser hides how much has arrived', async () => {
    const { app } = await start();
    const put: App['upload']['put'] = async (r) => ({
      ...(await app.upload.put(r)),
      header: () => null,
    });
    const checks = createChecks({ ...app, upload: { ...app.upload, put } }, PROBES);
    await checks.run('upload');
    expect(row(checks, 'upload')).toMatchObject({ outcome: 'refused', data: { range: null } });
  });

  it.each([true, false])('drives says what Google says: %s', async (canCreateDrives) => {
    const { app } = await start();
    const drive: App['drive'] = {
      ...app.drive,
      about: async () => ({ ...(await app.drive.about()), canCreateDrives }),
    };
    const checks = createChecks({ ...app, drive }, PROBES);
    await checks.run('drives');
    expect(row(checks, 'drives')).toMatchObject({
      outcome: 'confirmed',
      data: { canCreateDrives },
    });
  });

  it('drives is refused without an answer, and keep-forever confirmed when the mark goes', async () => {
    const { app } = await start();
    let mark = false;
    const drive = {
      ...app.drive,
      about: async () => ({ ...(await app.drive.about()), canCreateDrives: undefined }),
      keepRevision: async (_: string, __: string, keep: boolean) => void (mark = keep),
      revisions: async (id: string) =>
        (await app.drive.revisions(id)).map((r) => ({ ...r, keepForever: mark })),
    } as unknown as App['drive'];
    const checks = createChecks({ ...app, drive }, PROBES);
    await checks.run('drives');
    await checks.run('keep-forever');
    expect(row(checks, 'drives')?.outcome).toBe('refused');
    expect(row(checks, 'keep-forever')?.outcome).toBe('confirmed');
  });

  it('history is refused when a change makes no version of its own', async () => {
    const { app } = await start();
    const drive: App['drive'] = {
      ...app.drive,
      replaceText: async (id) => app.drive.get(id),
    };
    const checks = createChecks({ ...app, drive }, PROBES);
    await checks.run('history');
    expect(row(checks, 'history')).toMatchObject({
      outcome: 'refused',
      data: { headMoves: false },
    });
  });
});

describe('expiry', () => {
  it('is refused for a personal account and reports nothing about the other person', async () => {
    const ann = w.person('ann', { name: 'Ann Stone' });
    const { checks } = await start();
    await checks.run('expiry', ann.email);
    expect(row(checks, 'expiry')).toMatchObject({
      outcome: 'refused',
      data: { status: 403, reason: 'cannotSetExpiration' },
    });
    expect(JSON.stringify(checks.state.value)).not.toMatch(/ann@|Ann/);
  });

  it('is confirmed for a Workspace account, and again when the access is gone', async () => {
    sam = w.google.user('sam@work.example', { name: 'Sam Rivers', workspace: true });
    const ann = w.person('ann');
    const { checks } = await start();
    await checks.run('expiry', ann.email);
    expect(row(checks, 'expiry')?.outcome).toBe('confirmed');
    const { fileId } = kept<{ fileId: string }>(checks, 'expiry');
    await w.clock.advance(HOUR + 60_000);
    const again = await start();
    await again.checks.run('expiry', ann.email);
    expect(row(again.checks, 'expiry')).toMatchObject({
      outcome: 'confirmed',
      data: { isGone: true, minutesAfterEnd: 1 },
    });
    expect(await again.app.drive.permissions.list(fileId)).toHaveLength(1);
  });
});

describe('renewal', () => {
  it('measures a renewal', async () => {
    const { checks } = await start();
    await checks.run('renewal');
    expect(row(checks, 'renewal')).toMatchObject({
      outcome: 'confirmed',
      data: { minutesLeft: 60, seconds: 0 },
    });
  });
});

describe('the calendar mail', () => {
  const calendars = () => w.google.calendars(sam);

  async function waiting(o: Partial<DeviceOptions> = {}) {
    const found = await start(o);
    await found.app.auth.requestScope('calendar');
    await found.checks.run('calendar-mail');
    return found;
  }

  it('asks Google for both emails', async () => {
    await waiting();
    const events = calendars()[0]?.events.map(({ body }) => body);
    const minute = (n: number) => new Date(w.clock.now() + n * 60_000).toISOString();
    expect(events).toMatchObject([
      {
        start: { dateTime: minute(6) },
        reminders: { useDefault: false, overrides: [{ method: 'email', minutes: 5 }] },
      },
      {
        start: { date: addDays(today(w.clock.now()), 1) },
        reminders: { useDefault: false, overrides: [{ method: 'email', minutes: 0 }] },
      },
    ]);
  });

  it('keeps the calendar over a reload and one answer, and deletes it after the last', async () => {
    const name = 'one-browser';
    await waiting({ name });
    const { app, checks } = await start({ name });
    await app.auth.requestScope('calendar');
    expect(row(checks, 'calendar-mail')?.outcome).toBe('waiting');
    await checks.answer('calendar-mail', 'timed', { yes: true });
    expect(row(checks, 'calendar-mail')?.outcome).toBe('waiting');
    expect(calendars()).toHaveLength(1);

    await checks.answer('calendar-mail', 'day', { yes: true, hour: '00:00' });
    expect(row(checks, 'calendar-mail')).toMatchObject({ outcome: 'confirmed', left: false });
    expect(calendars()).toEqual([]);
    const text = report(PROBES, checks.state.value, {
      version: '1.2.3',
      browser: 'Firefox',
      at: '2027-01-01T00:00:00.000Z',
      personal: [],
    });
    expect(text).toContain('0004 calendar-mail: Works');
    expect(text).toContain('Yes, at 00:00');
  });

  it('is refused when an email did not come', async () => {
    const { checks } = await waiting();
    await checks.answer('calendar-mail', 'day', { yes: false });
    expect(calendars()).toHaveLength(1);
    await checks.answer('calendar-mail', 'timed', { yes: true });
    expect(row(checks, 'calendar-mail')?.outcome).toBe('refused');
    expect(calendars()).toEqual([]);
  });

  it('goes without an answer when the person cleans up', async () => {
    const { checks } = await waiting();
    await checks.cleanUp('calendar-mail');
    expect(calendars()).toEqual([]);
    expect(row(checks, 'calendar-mail')).toBeUndefined();
  });

  it('knows the calendar of a run that failed halfway, and of a clean-up that did', async () => {
    const { app, checks } = await start();
    await app.auth.requestScope('calendar');
    w.google.fail(
      (r) => r.method === 'POST' && r.url.includes('/events'),
      new Response('', { status: 400 }),
    );
    await checks.run('calendar-mail');
    expect(row(checks, 'calendar-mail')).toMatchObject({ outcome: 'failed', left: true });
    expect(calendars()).toHaveLength(1);
    await checks.run('calendar-mail');
    expect(calendars()).toHaveLength(1);

    w.google.fail((r) => r.method === 'DELETE', new Response('', { status: 400 }));
    await expect(checks.cleanUp('calendar-mail')).rejects.toMatchObject({ status: 400 });
    expect(row(checks, 'calendar-mail')?.left).toBe(true);
    await checks.cleanUp('calendar-mail');
    expect(calendars()).toEqual([]);
  });
});

describe('with a second person', () => {
  /** The fake, like Drive as far as anybody knows, does not report a grant. */
  async function shared(choose?: (ids: string[]) => string[], reportsGrants = false) {
    const ann = w.person('ann', { name: 'Ann Stone' });
    const { checks } = await start();
    await checks.run('share', ann.email);
    const link = row(checks, 'share')?.link ?? '';
    const late = [...w.google.files.values()].find(({ name }) => name === 'Late.txt')?.id ?? '';
    const signedIn = await w.app(ann);
    const { drive } = signedIn;
    const changes: App['drive']['changes'] = async (token) => {
      const page = await drive.changes(token);
      const grant = { fileId: late, removed: false };
      return reportsGrants ? { ...page, changes: [...page.changes, grant] } : page;
    };
    const app = withPicker({ ...signedIn, drive: { ...drive, changes } }, ann, choose);
    const theirs = createChecks(app, PROBES, link.split('shared=')[1]);
    return { app, checks, theirs, link, late };
  }

  it('picks 100 items with folders, and reads tags', async () => {
    const { checks, theirs, link } = await shared();
    expect(link).toMatch(/^#\/checks\?shared=[\w-]+$/);
    expect(row(checks, 'share')).toMatchObject({ outcome: 'waiting', data: { items: 100 } });
    await theirs.run('picker');
    expect(row(theirs, 'picker')).toMatchObject({
      outcome: 'confirmed',
      data: { offered: 100, before: { all: 0, folders: 0 }, after: { all: 100, folders: 2 } },
    });
    await theirs.run('tags');
    expect(row(theirs, 'tags')).toMatchObject({ outcome: 'confirmed' });
    await checks.answer('share', 'passed', { yes: true });
    expect(row(checks, 'share')).toMatchObject({ outcome: 'confirmed', link: null });
    expect(w.tree()).toEqual([]);
  }, 20_000);

  it.each([true, false])(
    'says whether the changes feed reports a grant: %s',
    async (isListed) => {
      const { app, theirs, late } = await shared((ids) => ids, isListed);
      const state = { done: false };
      const run = theirs.run('changes').finally(() => (state.done = true));
      while (!state.done) {
        await new Promise((resolve) => setTimeout(resolve));
        await w.clock.advance(1000);
      }
      await run;
      expect(row(theirs, 'changes')).toMatchObject({
        outcome: isListed ? 'confirmed' : 'refused',
        data: { isListed },
      });
      expect((await app.drive.get(late)).name).toBe('Late.txt');
    },
    20_000,
  );

  it('is refused when the Picker leaves folders out, and stops when nothing is picked', async () => {
    let answer = (ids: string[]) => ids;
    const { theirs } = await shared((ids) => answer(ids));
    answer = () => [];
    await theirs.run('tags');
    expect(row(theirs, 'tags')?.outcome).toBe('failed');
    answer = (ids) => (ids.length === 1 ? ids : ids.slice(2));
    await theirs.run('picker');
    expect(row(theirs, 'picker')).toMatchObject({
      outcome: 'refused',
      data: { after: { all: 98, folders: 0 } },
    });
  }, 20_000);

  it('tells the owner that the link is for somebody else', async () => {
    const { checks, link } = await shared();
    const own = createChecks(await w.app(sam), PROBES, link.split('shared=')[1]);
    await own.run('tags');
    expect(row(own, 'tags')?.outcome).toBe('failed');
    expect(row(checks, 'share')?.outcome).toBe('waiting');
  }, 20_000);
});

describe('open with', () => {
  it('waits for Drive to hand over the files', async () => {
    const { app, checks } = await start();
    await checks.run('open-with');
    const { fileIds } = kept<{ fileIds: string[] }>(checks, 'open-with');
    const open = (ids: string[]) =>
      noteLaunch(app, { action: 'open', ids, resourceKeys: {}, userId: 'u' });
    const isExpected = (ids: string[]) =>
      isForCheck(app, { action: 'open', ids, resourceKeys: {}, userId: 'u' });
    expect(await isExpected(['another'])).toBe(false);
    expect(await isExpected(fileIds)).toBe(true);
    expect(await open(['another'])).toBe(false);
    expect(await noteLaunch(app, { action: 'create', folderId: 'f', userId: 'u' })).toBe(false);
    expect(row(checks, 'open-with')?.outcome).toBe('waiting');
    expect(await open(fileIds)).toBe(true);
    expect(row(checks, 'open-with')).toMatchObject({
      outcome: 'confirmed',
      data: { asked: 2, received: 2 },
      left: true,
    });
    expect(await open(fileIds)).toBe(false);
    expect(await isExpected(fileIds)).toBe(false);
  });

  it('is refused when only one file arrives', async () => {
    const { app, checks } = await start();
    await checks.run('open-with');
    const { fileIds } = kept<{ fileIds: string[] }>(checks, 'open-with');
    await noteLaunch(app, {
      action: 'open',
      ids: fileIds.slice(0, 1),
      resourceKeys: {},
      userId: 'u',
    });
    expect(row(checks, 'open-with')?.outcome).toBe('refused');
  });
});

describe('the folder', () => {
  it('stays while another row has something in it', async () => {
    const { checks } = await start();
    await checks.run('upload');
    await checks.run('history');
    await checks.cleanUp('upload');
    expect(folders()).toHaveLength(1);
    await checks.cleanUp('history');
    expect(folders()).toEqual([]);
  });

  it('is made once for probes that ask together, and again after it went to the trash', async () => {
    const { app, checks } = await start();
    await Promise.all([checks.run('upload'), checks.run('history')]);
    expect(folders()).toHaveLength(1);
    await app.drive.update(checks.state.value.folderId ?? '', { trashed: true });
    await checks.run('upload');
    expect(folders()).toHaveLength(1);
  });

  it('is found again when the answer to its creation was lost', async () => {
    let lose = true;
    const { checks } = await start({
      after(r) {
        const isFolder = r.method === 'POST' && new URL(r.url).pathname === '/drive/v3/files';
        if (!isFolder || !lose) return;
        lose = false;
        throw new TypeError('fetch failed');
      },
    });
    await checks.run('upload');
    await checks.run('upload');
    expect(folders()).toHaveLength(1);
    await checks.cleanUpAll();
    expect(w.tree()).toEqual([]);
  });
});

describe('the runner', () => {
  const probe = (o: Partial<Probe>): Probe => ({
    id: 'one',
    decision: '0001',
    title: () => 'One',
    about: () => '',
    run: async () => ({ outcome: 'confirmed', detail: '' }),
    ...o,
  });

  it('calls the probe before it returns, once at a time', async () => {
    const calls: string[] = [];
    const slow = probe({
      async run({ input }) {
        calls.push(input);
        return { outcome: 'confirmed', detail: '' };
      },
    });
    const { checks } = await start({}, [slow]);
    const first = checks.run('one', 'a');
    expect(calls).toEqual(['a']);
    expect([...checks.busy.value]).toEqual(['one']);
    await checks.run('one', 'b');
    await first;
    expect(calls).toEqual(['a']);
    expect([...checks.busy.value]).toEqual([]);
  });

  it('keeps no personal data of what came back', async () => {
    const chatty = probe({
      run: async ({ input }) => ({
        outcome: 'refused',
        detail: `${input} is not Sam`,
        data: { user: 'Sam Rivers <sam@example.com>' },
      }),
    });
    const { checks } = await start({}, [chatty]);
    await checks.run('one', 'ann@example.com');
    expect(row(checks, 'one')).toMatchObject({
      detail: '[address] is not [removed]',
      data: { user: '[removed] <[address]>' },
    });
  });

  it('says why a probe stopped, but nothing when the person has left', async () => {
    const broken = probe({
      run: async ({ app }) => {
        await app.drive.get('nowhere');
        return { outcome: 'confirmed', detail: '' };
      },
    });
    const { checks } = await start({}, [broken]);
    await checks.run('one');
    expect(row(checks, 'one')).toMatchObject({
      outcome: 'failed',
      detail: expect.stringContaining('404') as string,
    });
    const before = checks.state.value;
    checks.stop();
    await checks.run('one');
    expect(checks.state.value).toEqual(before);
  });
});

it('one browser reads what another has kept', async () => {
  const { checks } = await start();
  await checks.run('date');
  await (await openCache('elsewhere')).wipe();
  const other = await start({ name: 'elsewhere' });
  expect(row(other.checks, 'date')?.outcome).toBe('confirmed');
});
