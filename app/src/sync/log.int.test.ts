import { FakeGoogle } from '@deedbox/fake-google';
import type { FakeUser } from '@deedbox/fake-google';
import { beforeEach, expect, it } from 'vitest';
import { openDevice } from '../../test/device.ts';
import type { Device } from '../../test/device.ts';
import { testClock } from '../core/testing.ts';
import type { ActivityEvent } from '../vault/formats.ts';
import { createLog } from './log.ts';
import type { LogOptions } from './log.ts';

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
