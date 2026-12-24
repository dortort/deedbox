import { randomBytes } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import { expect, test } from '../../support/fixtures.ts';

test('a large file from disk reaches Google whole', async ({
  app,
  google,
  inPage,
  me,
  page,
}, info) => {
  const bytes = randomBytes(6_000_000);
  const path = info.outputPath('Deed.pdf');
  writeFileSync(path, bytes);
  await app.open();
  const uploader =
    await inPage<typeof import('../../support/uploader.ts')>('e2e/support/uploader.ts');
  const input = await page.evaluateHandle(() => {
    const made = document.createElement('input');
    made.type = 'file';
    return made;
  });
  await input.setInputFiles(path);
  const { id, sent } = await uploader.evaluate(
    ({ upload }, o) => {
      const [file] = o.input.files ?? [];
      if (!file) throw new Error('no file');
      return upload(file, o.token);
    },
    { input, token: google.token(me.user, ['drive.file']) },
  );
  expect(sent.length, 'it shows how far it is').toBeGreaterThan(0);
  expect(sent.at(-1)).toBe(bytes.length);
  expect(sent).toEqual(sent.toSorted((a, b) => a - b));
  const stored = google.files.get(id);
  expect(stored).toMatchObject({ name: 'Deed.pdf', mimeType: 'application/pdf' });
  expect(Buffer.from(stored?.content ?? []).equals(bytes)).toBe(true);
});
