import { afterEach, describe, expect, it, vi } from 'vitest';
import { seedVault } from '../../../test/seed.ts';
import type { SeedRole } from '../../../test/seed.ts';
import { world } from '../../../test/world.ts';
import { settle } from '../../core/testing.ts';
import { createJobs } from '../../jobs/runner.ts';
import { turnOnCalendar } from '../../reminders/calendar.ts';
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

afterEach(() => {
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
