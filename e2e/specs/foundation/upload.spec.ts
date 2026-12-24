import { randomBytes } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import { expect, test } from '../../support/fixtures.ts';

const UPLOADS = 'https://www.googleapis.com/upload/drive/v3/files?uploadType=resumable';

test('a large file from disk reaches Google whole', async ({ app, google, me, page }, info) => {
  const bytes = randomBytes(6_000_000);
  const path = info.outputPath('Deed.pdf');
  writeFileSync(path, bytes);
  await app.open();
  await page.evaluate(() => {
    const input = document.createElement('input');
    input.type = 'file';
    input.id = 'from-disk';
    document.body.append(input);
  });
  await page.locator('#from-disk').setInputFiles(path);
  const steps = await page.evaluate(
    async ({ url, token }) => {
      const file = document.querySelector<HTMLInputElement>('#from-disk')?.files?.[0];
      if (!file) throw new Error('no file');
      const started = await fetch(url, {
        method: 'POST',
        headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
        body: JSON.stringify({ name: file.name, mimeType: file.type }),
      });
      // Only this kind of request reports progress, so the app sends files with it.
      return new Promise<number[]>((resolve, reject) => {
        const put = new XMLHttpRequest();
        const sent: number[] = [];
        put.upload.addEventListener('progress', ({ loaded }) => sent.push(loaded));
        put.addEventListener('load', () => resolve(sent));
        put.addEventListener('error', () => reject(new Error('the upload failed')));
        put.open('PUT', started.headers.get('location') ?? '');
        put.send(file);
      });
    },
    { url: UPLOADS, token: google.token(me.user, ['drive.file']) },
  );
  expect(steps.at(-1)).toBe(bytes.length);
  const stored = [...google.files.values()].find(({ name }) => name === 'Deed.pdf');
  expect(Buffer.from(stored?.content ?? []).equals(bytes)).toBe(true);
});
