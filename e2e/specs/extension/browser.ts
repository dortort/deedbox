import { cpSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { AxeBuilder } from '@axe-core/playwright';
import { chromium } from '@playwright/test';
import type { BrowserContext, Page } from '@playwright/test';
import { extensionId } from '../../../extension/manifest.ts';
import { APP_ORIGIN } from '../../../extension/origins.ts';
import { gmail } from '../../fixtures/gmail/gmail.ts';
import type { Mail } from '../../fixtures/gmail/gmail.ts';
import { AppPage } from '../../support/app.ts';
import { expect, test as base } from '../../support/fixtures.ts';
import { gateSaves } from '../../support/saves.ts';

const root = join(import.meta.dirname, '../../..');
const unpacked = join(root, 'dist-meta/extension');
const id = extensionId(readFileSync(join(root, 'extension/key.pub'), 'utf8'));
const VIEWPORT = { width: 1280, height: 800 };

// Without it Playwright does not tell of the popup, which only a click on the icon opens for real.
process.env['PW_CHROMIUM_ATTACH_TO_OTHER'] = '1';

function allowed(folder: string): string {
  cpSync(unpacked, folder, { recursive: true });
  const file = join(folder, 'manifest.json');
  const text = readFileSync(file, 'utf8');
  writeFileSync(file, text.replace('"optional_host_permissions"', '"host_permissions"'));
  return folder;
}

interface ExtensionFixtures {
  /** Set up front, because nothing can click on Chrome's question. */
  isAllowed: boolean;
  mail: Mail;
  popup: (tab: Page) => Promise<Page>;
}

export const test = base.extend<ExtensionFixtures>({
  isAllowed: [false, { option: true }],

  site: async ({ served, fake, google }, use) => {
    fake.route(new URL(APP_ORIGIN).hostname, async (request) => {
      const { pathname, search } = new URL(request.url);
      const answer = await fetch(`${served.origin}${pathname}${search}`);
      return new Response(await answer.arrayBuffer(), {
        status: answer.status,
        headers: { 'content-type': answer.headers.get('content-type') ?? '' },
      });
    });
    // A whole Chromium also asks for the icon of the tab.
    fake.route('accounts.google.com', async (request) =>
      new URL(request.url).pathname === '/favicon.ico'
        ? new Response(null, { status: 204 })
        : google.handle(request),
    );
    await use({ ...served, origin: APP_ORIGIN });
    served.restore();
  },

  mail: async ({ fake, google: _google }, use) => {
    const mail = gmail();
    for (const host of ['mail.google.com', 'mail-attachment.googleusercontent.com']) {
      fake.route(host, (request) => mail.handle(request));
    }
    await use(mail);
  },

  person: async ({ fake, google, site, time, errors, isAllowed, recorder }, use, info) => {
    if (!existsSync(unpacked)) throw new Error('Run pnpm build first.');
    const folder = isAllowed ? allowed(info.outputPath('extension')) : unpacked;
    const contexts: BrowserContext[] = [];
    await use(async (email) => {
      const user = google.user(email);
      const context = await chromium.launchPersistentContext('', {
        channel: 'chromium',
        ...(process.env['DEEDBOX_CHROMIUM'] && {
          executablePath: process.env['DEEDBOX_CHROMIUM'],
        }),
        viewport: VIEWPORT,
        ...(info.project.use.colorScheme && { colorScheme: info.project.use.colorScheme }),
        ...(info.project.use.deviceScaleFactor && {
          deviceScaleFactor: info.project.use.deviceScaleFactor,
        }),
        locale: 'en-GB',
        timezoneId: 'Europe/London',
        proxy: { server: fake.proxy, bypass: 'localhost,127.0.0.1' },
        ignoreDefaultArgs: ['--disable-popup-blocking'],
        args: [
          `--disable-extensions-except=${folder}`,
          `--load-extension=${folder}`,
          '--enable-unsafe-extension-debugging',
          // Workers of the site and the extension have no context that could ignore them.
          '--ignore-certificate-errors',
          // Chromium asks Google about forms. A second --disable-features would drop Playwright's.
          '--autofill-server-url=http://127.0.0.1:9/',
        ],
      });
      contexts.push(context);
      await context.clock.install({ time: time.now() });
      await gateSaves(context);
      context.on('console', (message) => {
        if (message.type() === 'error') {
          errors.seen.push(`${message.text()} (${message.location().url})`);
        }
      });
      context.on('weberror', (error) => errors.seen.push(String(error.error().stack)));
      const page = context.pages()[0] ?? (await context.newPage());
      await recorder?.film(page, email.slice(0, email.indexOf('@')));
      return { user, context, page, app: new AppPage(page, user, site.origin, recorder !== null) };
    });
    await recorder?.finish();
    await Promise.all(contexts.map((context) => context.close()));
  },

  popup: async ({ context }, use) => {
    const devtools = await context.browser()?.newBrowserCDPSession();
    if (!devtools) throw new Error('this browser has no DevTools');
    await use(async (tab) => {
      await tab.bringToFront();
      const filter = [{ type: 'tab' }];
      const { targetInfos } = await devtools.send('Target.getTargets', { filter });
      const target = targetInfos.find(({ url }) => url === tab.url());
      if (!target) throw new Error(`no tab shows ${tab.url()}`);
      const opening = context.waitForEvent('page');
      // Not in the types of Playwright yet. Like a click, it lets the extension see this one tab.
      await devtools.send(
        'Extensions.triggerAction' as never,
        { id, targetId: target.targetId } as never,
      );
      const popup = await opening;
      await popup.waitForLoadState();
      return popup;
    });
    await devtools.detach();
  },
});

/** Like the check of the app, but without the second tab that would close a popup. */
export async function expectAccessible(popup: Page): Promise<void> {
  for (const colorScheme of ['dark', 'light'] as const) {
    await popup.emulateMedia({ colorScheme, reducedMotion: 'reduce' });
    const { violations } = await new AxeBuilder({ page: popup }).setLegacyMode().analyze();
    expect(violations.map(({ id: rule, nodes }) => [rule, nodes.map((n) => n.html)])).toEqual([]);
  }
}

export { expect };
