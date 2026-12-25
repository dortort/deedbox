import { afterEach, describe, expect, it, vi } from 'vitest';
import { lockFields } from '../../../test/lockedFields.ts';
import { seedVault } from '../../../test/seed.ts';
import type { SeedRole } from '../../../test/seed.ts';
import { world } from '../../../test/world.ts';
import { settle } from '../../core/testing.ts';
import { createJobs } from '../../jobs/runner.ts';
import { turnOnCalendar } from '../../reminders/calendar.ts';
import { fieldLock, readField, requestUnlock } from '../../vault/fieldLock.ts';
import { unlock } from '../../vault/fieldLockSetup.ts';
import { editPage } from '../../vault/ops/pages.ts';
import { prefsOf } from '../../vault/privateStore.ts';
import feature from './feature.ts';
import { leftBehind } from './left.ts';

const spec = {
  name: 'Rivers',
  pages: [{ type: 'insurance.home', title: 'Home insurance', id: 'home' }],
};
const REMINDER = {
  title: 'Renew',
  due: '2027-05-14',
  notify: ['P0D' as const],
  repeat: 'NONE' as const,
  notes: '',
  auto: null,
};

const PASSPHRASE = 'heron under the harbour roof';

afterEach(() => {
  fieldLock.value = null;
  requestUnlock.value = null;
  vi.unstubAllGlobals();
});

describe('for each role', () => {
  async function openAs(as: SeedRole) {
    const w = world();
    const ann = w.person('ann');
    const v = await w.open(ann, await seedVault(w.google, ann, spec, { as }));
    // Nothing is offered before the preferences are known.
    await prefsOf(v.app).edit((e) => e.set(['ui', 'test'], true));
    await v.app.auth.requestScope('calendar');
    const shown = () =>
      feature.panels?.filter((p) => p.when?.({ vault: v } as never)).map((p) => p.slot);
    const run = async () => {
      const jobs = createJobs(v, feature.jobs ?? []);
      await jobs.request('calendar');
      jobs.stop();
      return w.google.calendars(ann).map(({ events }) => events.length);
    };
    return { v, shown, run };
  }

  it('full: Settings, an offer once there is a reminder, and the job', async () => {
    vi.stubGlobal('location', new URL('https://app.example/'));
    const { v, shown, run } = await openAs('full');
    expect(shown()).toEqual(['settings.section']);
    await editPage(v, 'home', (e) => e.reminder('r1', REMINDER));
    expect(shown()).toEqual(['settings.section', 'home.card']);
    expect(await run()).toEqual([]);
    await turnOnCalendar(v);
    expect(shown()).toEqual(['settings.section']);
    expect(await run()).toEqual([1]);
  });

  it.each<SeedRole>(['partial-edit', 'partial-view'])('%s: nothing', async (as) => {
    const { v, shown } = await openAs(as);
    expect(shown()).toEqual([]);
    const jobs = createJobs(v, feature.jobs ?? []);
    expect(Object.keys(jobs.state.value)).toEqual([]);
    jobs.stop();
  });

  it('nothing at all in a copy that is built without it', async () => {
    const w = world();
    const ann = w.person('ann');
    const v = await w.open(ann, await seedVault(w.google, ann, spec));
    await prefsOf(v.app).edit((e) => e.set(['ui', 'calendar.x'], 'gone'));
    const off = { ...v, app: { ...v.app, config: { ...v.app.config, calendar: false } } };
    const shown = feature.panels?.filter((p) => p.when?.({ vault: off } as never));
    expect(shown).toEqual([]);
  });
});

it('writes the same while the sensitive details are locked and once they are open', async () => {
  vi.stubGlobal('location', new URL('https://app.example/'));
  const w = world();
  const ann = w.person('ann');
  const fields = { passportNumber: '533380006' };
  const sam = { id: 'sam', type: 'family.person', title: 'Sam Rivers', fields };
  const v = await w.open(ann, await seedVault(w.google, ann, { name: 'Rivers', pages: [sam] }));
  await v.app.auth.requestScope('calendar');
  await lockFields(w, v, PASSPHRASE);
  await turnOnCalendar(v);
  await editPage(v, 'sam', (e) =>
    e.reminder('r1', { ...REMINDER, title: 'Renew 533380006', notes: 'It is 533380006' }),
  );
  // A job that runs by itself must not open a dialog.
  const asked = vi.fn(async () => false);
  requestUnlock.value = asked;
  const run = async () => {
    const jobs = createJobs(v, feature.jobs ?? []);
    await jobs.request('calendar');
    jobs.stop();
    return structuredClone(w.google.calendars(ann)[0]?.events ?? []);
  };
  const passport = () => {
    const page = v.model.pages.value.get('sam');
    return page && readField(page, 'passportNumber').state;
  };

  const locked = await run();
  expect(passport()).toBe('locked');
  expect(locked.map(({ body }) => body['summary'])).toEqual(['Reminder: Family member']);
  expect(JSON.stringify(locked)).not.toContain('533380006');

  await unlock(v, { passphrase: PASSPHRASE }, new AbortController().signal);
  await expect.poll(passport).toBe('value');
  expect(await run()).toEqual(locked);
  expect(asked).not.toHaveBeenCalled();
});

describe('the calendars of lost households', () => {
  it('are found at the start, and again when a household is closed', async () => {
    const w = world();
    const ann = w.person('ann');
    const ref = await seedVault(w.google, ann, spec);
    const v = await w.open(ann, ref);
    await v.app.auth.requestScope('calendar');
    await turnOnCalendar(v);

    const app = await w.app(ann);
    const stop = feature.start?.(app);
    await settle();
    expect(leftBehind.value).toEqual([]);

    await v.app.drive.update(ref.id, { trashed: true });
    v.feed.stop();
    app.vault.value = v;
    app.vault.value = null;
    await expect.poll(() => leftBehind.value.map(({ name }) => name)).toEqual(['Rivers']);
    stop?.();
    expect(leftBehind.value).toEqual([]);
  });

  it('are not looked for before the sign-in', async () => {
    const w = world();
    const app = await w.app(w.person('ann'));
    const get = vi.spyOn(app.drive, 'get');
    await app.auth.signOut();
    const stop = feature.start?.(app);
    await settle();
    expect(get).not.toHaveBeenCalled();
    stop?.();
  });
});
