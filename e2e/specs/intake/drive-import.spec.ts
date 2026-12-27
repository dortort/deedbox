import type { FakeGoogle } from '@deedbox/fake-google';
import type { VaultSpec } from '@deedbox/app/test/seed.ts';
import { passport } from '../../fixtures/files/papers.ts';
import { expect, test } from '../../support/fixtures.ts';
import type { Person } from '../../support/fixtures.ts';
import { pick } from '../sharing/joinInvite.ts';

type Load = <T>(path: string) => Promise<T>;

const HOUSEHOLD: VaultSpec = {
  name: 'Rivers household',
  pages: [{ id: 'house', type: 'insurance.home', title: 'Home insurance' }],
};

/** Puts files next to the household, as a scanner that saves to Google Drive does. */
async function scan(google: FakeGoogle, { user, page }: Person, load: Load, names: string[]) {
  const { openApp } = await load<typeof import('@deedbox/app/test/device.ts')>('/test/device.ts');
  const { uploadFile } =
    await load<typeof import('@deedbox/app/src/google/upload.ts')>('/src/google/upload.ts');
  const { testClock } =
    await load<typeof import('@deedbox/app/src/core/testing.ts')>('/src/core/testing.ts');
  const clock = testClock(await page.evaluate(() => Date.now()));
  const app = await openApp(google, user, { clock });
  for (const name of names) {
    const type = name.endsWith('.pdf') ? 'application/pdf' : 'text/plain';
    const file = new File([passport, name], name, { type });
    await uploadFile(app.upload, { name, parents: ['root'] }, file, {});
  }
}
const isScan = (name: string) => name.includes('Scan ');
const named = (google: FakeGoogle, name: string) =>
  [...google.files.values()].filter((file) => file.name === name);

test('PDFs from Google Drive are copied once, and the originals stay @mobile @docs', async ({
  app,
  google,
  load,
  me,
  page,
  picture,
  seed,
}) => {
  await seed(me, HOUSEHOLD);
  const names = ['Scan 1.pdf', 'Scan 2.pdf'];
  await scan(google, me, load, [...names, 'Shopping.txt']);
  const originals = names.map((name) => structuredClone(named(google, name)[0]));
  await app.open('/add');
  await app.signIn();
  await expect(app.heading).toHaveText('Add files');
  const main = page.getByRole('main');
  const open = main.getByRole('button', { name: 'Choose files in Google Drive' });
  const result = main
    .getByRole('region')
    .filter({ hasText: /Google Drive\.|your household\./ })
    .last();

  const offered = await pick(page, open, isScan);
  expect(offered.join()).not.toContain('Shopping');
  await expect(main).toContainText('2 files copied from Google Drive.');
  await picture('Two scans copied from Google Drive', { docs: 'copied', of: result });
  await app.axe();
  await pick(page, open, isScan);
  await expect(main).toContainText('2 files are already in your household.');
  await picture('The same scans picked again', { docs: 'again', of: result });
  await app.axe();
  for (const [i, name] of names.entries()) {
    const files = named(google, name);
    expect(files).toHaveLength(2);
    expect(files.find(({ id }) => id === originals[i]?.id)).toEqual(originals[i]);
    expect(files.find(({ id }) => id !== originals[i]?.id)?.appProperties).toMatchObject({
      'vf.src': 'drive',
      'vf.from': originals[i]?.id,
    });
  }
  await main.getByRole('link', { name: 'Scan 1.pdf' }).click();
  await expect(app.heading).toHaveText('Scan 1.pdf');
  await app.goto('/inbox');
  await expect(main).toContainText('Scan 2.pdf');
});

test('somebody who edits one record imports into it, and a reader is not asked', async ({
  google,
  load,
  person,
  seed,
}) => {
  const editor = await person('eve@example.com');
  await seed(editor, HOUSEHOLD, { as: 'partial-edit' });
  await scan(google, editor, load, ['Scan.pdf']);
  await editor.app.open('/add?page=house');
  await editor.app.signIn();
  const main = editor.page.getByRole('main');
  const button = 'Choose files in Google Drive';
  await pick(editor.page, main.getByRole('button', { name: button }), (n) =>
    n.includes('Scan.pdf'),
  );
  await expect(main).toContainText('1 file copied from Google Drive.');
  await editor.app.goto('/p/house');
  await expect(main).toContainText('Scan.pdf');

  const reader = await person('ray@example.com');
  await seed(reader, HOUSEHOLD, { as: 'partial-view' });
  await reader.app.open('/add?page=house');
  await reader.app.signIn();
  await expect(reader.app.heading).toHaveText('Add files');
  await expect(reader.page.getByRole('main')).toContainText('not add files to it');
  await expect(reader.page.getByRole('button', { name: button })).toHaveCount(0);
});
