import { expect, it } from 'vitest';
import { world } from '../../test/world.ts';
import { report } from '../checks/report.ts';
import { createChecks } from '../checks/runner.ts';
import probes from './calendarRecurrence.probe.ts';

const ID = 'calendar-recurrence';

async function start() {
  const w = world();
  const sam = w.person('sam');
  const app = await w.app(sam);
  await app.auth.requestScope('calendar');
  const checks = createChecks(app, probes);
  await checks.load();
  return { w, sam, checks, row: () => checks.state.value.rows[ID] };
}

it('is confirmed when Google repeats on the days that the app shows', async () => {
  const { w, sam, checks, row } = await start();
  await checks.run(ID);
  expect(row()).toMatchObject({ outcome: 'confirmed', left: true });
  expect(row()?.data).toMatchObject([
    { google: ['2028-01-31', '2028-02-29', '2028-03-31', '2028-04-30'].concat(rest31) },
    { rule: 'RRULE:FREQ=MONTHLY;BYMONTHDAY=28,29,30;BYSETPOS=-1' },
    {
      google: ['2028-02-29', '2029-02-28', '2030-02-28', '2031-02-28', '2032-02-29'].concat(rest29),
    },
  ]);
  const about = { version: '1.2.3', browser: 'Firefox', at: '', personal: [] };
  expect(report(probes, checks.state.value, about)).toContain(`0004 ${ID}: Works`);

  await checks.run(ID);
  expect(w.google.calendars(sam)).toHaveLength(1);
  await checks.cleanUp(ID);
  expect(w.google.calendars(sam)).toEqual([]);
});
const rest31 = ['2028-05-31', '2028-06-30', '2028-07-31', '2028-08-31'];
const rest29 = ['2033-02-28', '2034-02-28', '2035-02-28'];

it('is refused when Google leaves out the short months', async () => {
  const { w, checks, row } = await start();
  const items = ['2028-01-31', '2028-03-31', '2028-05-31'].map((date, i) => ({
    id: `day${i}`,
    status: 'confirmed',
    start: { date },
    end: { date },
  }));
  w.google.fail((r) => r.url.includes('/instances'), Response.json({ items }));
  await checks.run(ID);
  expect(row()).toMatchObject({ outcome: 'refused', left: true });
});
