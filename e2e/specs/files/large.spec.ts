import { randomBytes } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import { expect, test } from '../../support/fixtures.ts';

const SIZE = 60_000_000;
const isUpload = (r: Request) => r.method === 'PUT';

test('a file of 60 MB goes on after its connection broke', async ({
  allowErrors,
  app,
  google,
  me,
  page,
  seed,
}, info) => {
  const bytes = randomBytes(SIZE);
  const path = info.outputPath('Survey of the house.pdf');
  writeFileSync(path, bytes);
  await seed(me, { name: 'Rivers household' });
  await app.open('/add');
  await app.signIn();
  allowErrors(/net::ERR_/);

  const ranges: (string | null)[] = [];
  // Chromium repeats a request by itself on every other connection it has open, before it tells the
  // app that one broke. So all fail until the app asks how much has arrived.
  google.fail((r) => isUpload(r) && !r.headers.has('content-range'), 'network', 10);
  google.delay((r) => {
    if (isUpload(r)) ranges.push(r.headers.get('content-range'));
    return isUpload(r);
  }, 300);
  await page.getByLabel('Choose files').setInputFiles(path);
  const uploads = page.getByRole('region', { name: 'Files being added' });
  await expect(uploads.getByRole('progressbar')).toBeVisible();
  await expect(uploads.getByRole('link', { name: 'Survey of the house.pdf' })).toBeVisible({
    timeout: 60_000,
  });

  const [whole, ...others] = [...google.files.values()].filter(({ name }) =>
    name.startsWith('Survey'),
  );
  expect(others).toEqual([]);
  expect(Buffer.from(whole?.content ?? []).equals(bytes)).toBe(true);
  // It sent only the rest.
  expect(ranges).toContain(`bytes */${SIZE}`);
  expect(ranges.at(-1)).toMatch(new RegExp(`^bytes [1-9]\\d+-${SIZE - 1}/${SIZE}$`));
});
