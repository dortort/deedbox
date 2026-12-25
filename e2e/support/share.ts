import type { Page } from '@playwright/test';
import type { Site } from './site.ts';

/** The clock of a test moves the pages only, and the service worker must agree with them. */
export async function setWorkerClock(page: Page, site: Site): Promise<void> {
  const ahead = (await page.evaluate(() => Date.now())) - Date.now();
  const clock = `{
    const Real = Date;
    self.Date = class extends Real {
      constructor(...o) { super(...(o.length ? o : [Real.now() + ${ahead}])); }
      static now() { return Real.now() + ${ahead}; }
    };
  }`;
  site.replace('/app/sw.js', `${clock}\n${site.read('/app/sw.js')}`);
}

/** Shares files from the disk the way Android does, with a form that is posted to the app. */
export async function share(page: Page, site: Site, paths: string[]): Promise<void> {
  await page.goto('about:blank');
  await page.setContent(
    `<form method="post" enctype="multipart/form-data" action="${site.origin}/app/share">
      <input type="file" name="files" multiple><button>Share</button>
    </form>`,
  );
  await page.locator('input').setInputFiles(paths);
  await page.getByRole('button', { name: 'Share' }).click();
  await page.waitForURL(/#\/inbox\/shared\//);
}
