import { FakeGoogle } from '@deedbox/fake-google';
import type { FakeUser } from '@deedbox/fake-google';
import { beforeEach, describe, expect, it } from 'vitest';
import { openDevice } from '../../test/device.ts';
import type { Device } from '../../test/device.ts';
import { testClock } from '../core/testing.ts';
import { GoogleError } from '../google/http.ts';
import type { ActivityEvent } from '../vault/formats.ts';
import { createLog } from './log.ts';
import type { LogOptions } from './log.ts';

const MINUTE = 60_000;
const SPACE = 'appDataFolder';

let clock = testClock();
let google: FakeGoogle;
let ann: FakeUser;
beforeEach(() => {
  clock = testClock();
  google = new FakeGoogle({ now: () => clock.now() });
  ann = google.user('ann@example.com');
});

const view = (id: string, title = ''): ActivityEvent => ({
  id,
  t: new Date(clock.now()).toISOString(),
  by: ann.permissionId,
  type: 'view',
  title,
});

let device: Device;
let o: LogOptions;
beforeEach(async () => {
  device = await openDevice(google, ann, { clock });
  const [fileId = ''] = await device.drive.ids(1, SPACE);
  const create = { name: 'views.jsonl', parents: [SPACE], mimeType: 'application/x-ndjson' };
  o = { fileId, create, vaultId: 'private/views.jsonl', space: SPACE };
});
const names = () => [...google.files.values()].map(({ name }) => name).toSorted();
const fill = async () => {
  const events = Array.from({ length: 30 }, (_, i) => view(`v${i}`, 'x'.repeat(20_000)));
  await device.cache.apply(o.vaultId, { put: [], remove: [], events });
};

it('archives a log of the app-data folder too', async () => {
  await fill();
  await createLog(device, o).flush();
  expect(names()).toEqual(['2027-01.views.jsonl', 'views.jsonl']);
});

describe('clear', () => {
  it('leaves nothing: no archive, no earlier version, no copy, nothing unsent', async () => {
    const log = createLog(device, o);
    await fill();
    await log.flush();
    const [copy = ''] = await device.drive.ids(1, SPACE);
    const create = { name: 'views.jsonl', parents: [SPACE], mimeType: 'application/x-ndjson' };
    await device.drive.createText({ id: copy, ...create }, JSON.stringify(view('copy')));
    const other = { name: 'prefs.json', parents: [SPACE], mimeType: 'application/json' };
    await device.drive.createText(other, '{}');
    await log.append(view('unsent'));
    expect(names()).toEqual(['2027-01.views.jsonl', 'prefs.json', 'views.jsonl', 'views.jsonl']);

    await log.clear();
    expect(names()).toEqual(['prefs.json', 'views.jsonl']);
    expect(await log.read()).toEqual([]);
    expect(await device.drive.revisions(o.fileId)).toHaveLength(1);
    await clock.advance(5 * MINUTE);
    expect(await log.read()).toEqual([]);
  });

  it('lets this device and others go on afterwards', async () => {
    const laptop = await openDevice(google, ann, { clock });
    const logs = [createLog(device, o), createLog(laptop, o)] as const;
    await logs[0].append(view('old'));
    await logs[0].flush();
    await clock.advance(5 * MINUTE);
    await logs[0].clear();
    await logs[0].append(view('a'));
    await logs[1].append(view('b'));
    await clock.advance(5 * MINUTE);
    expect((await logs[0].read()).map(({ id }) => id)).toEqual(['a', 'b']);
  });

  it('makes no file where there was none', async () => {
    const log = createLog(device, o);
    await log.append(view('unsent'));
    await log.clear();
    await clock.advance(MINUTE);
    expect(names()).toEqual([]);
  });

  it('says so when it did not work, and then forgets nothing', async () => {
    let online = true;
    device = await openDevice(google, ann, {
      clock,
      before() {
        if (!online) throw new TypeError('fetch failed');
      },
    });
    const log = createLog(device, o);
    await log.append(view('a'));
    await log.flush();
    online = false;
    await expect(log.clear()).rejects.toBeInstanceOf(GoogleError);
    online = true;
    expect((await log.read()).map(({ id }) => id)).toEqual(['a']);
  });
});
