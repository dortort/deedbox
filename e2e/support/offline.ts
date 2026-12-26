import { expect } from '@playwright/test';
import type { Page } from '@playwright/test';
import type { Site } from './site.ts';

export async function expectScreensKept(page: Page, site: Site): Promise<void> {
  const list = /"?\/app\/(?:assets|vendor\/pdfjs)\/[^`"']+/g;
  const files = (site.read('/app/sw.js').match(list) ?? []).map((path) => path.replace('"', ''));
  expect(files.length).toBeGreaterThan(20);
  const left = async () => {
    const names = await page.evaluate(async () => {
      const cache = await caches.open('deedbox-files');
      return (await cache.keys()).map(({ url }) => new URL(url).pathname);
    });
    return files.filter((file) => !names.includes(file));
  };
  // How long the worker takes depends on the machine. What it must not do is stop.
  let missing = await left();
  while (missing.length > 0) {
    const before = missing.length;
    await expect
      .poll(async () => (missing = await left()).length, { message: `${missing[0]} is not kept` })
      .toBeLessThan(before);
  }
}
