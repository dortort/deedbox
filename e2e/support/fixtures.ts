import { join } from 'node:path';
import { setTimeout } from 'node:timers/promises';
import { expect, test as base } from '@playwright/test';
import type { BrowserContext, JSHandle, Locator, Page } from '@playwright/test';
import type { SeedRole, VaultSpec } from '@deedbox/app/test/seed.ts';
import type { VaultRef } from '@deedbox/app/src/vault/open.ts';
import { FakeGoogle } from '@deedbox/fake-google';
import type { FakeUser } from '@deedbox/fake-google';
import { startFakeServer } from '@deedbox/fake-google/server.ts';
import { build, createServer } from 'vite';
import { AppPage } from './app.ts';
import { DocsRecorder } from './docsRecorder.ts';
import { Recorder } from './recorder.ts';
import { betweenSaves, gateSaves } from './saves.ts';
import { serveSite } from './site.ts';
import type { Site } from './site.ts';

export interface Person {
  user: FakeUser;
  context: BrowserContext;
  page: Page;
  app: AppPage;
}

export interface Options {
  dist: 'dist' | 'dist-full';
  /** A report of the flows into `report/`, or the media of the guides into `site/content/media/`. */
  record: false | 'report' | 'docs';
}

export interface Picture {
  /** Whose screen, if not Sam's. */
  page?: Page;
  /** The name of the screenshot in the guide; a docs run takes only named pictures. */
  docs?: string;
  /** The part of the screen that the picture is cropped to. */
  of?: Locator;
}

export interface Fixtures {
  google: FakeGoogle;
  person: (email: string) => Promise<Person>;
  me: Person;
  app: AppPage;
  seed: (person: Person, spec: VaultSpec, o?: { as?: SeedRole }) => Promise<VaultRef>;
  advance: (ms: number) => Promise<void>;
  inPage: <T>(path: string) => Promise<JSHandle<T>>;
  /** `page` is the screen the chapter happens on, if not Sam's. */
  chapter: (title: string, body: () => Promise<void>, page?: Page) => Promise<void>;
  picture: (name: string, o?: Picture) => Promise<void>;
  /** Films a page that the fixtures did not open, such as the popup of the extension. */
  film: (page: Page, name: string) => Promise<void>;
  /** Ends the film of a page before it closes, as the popup of the extension does. */
  stopFilming: (page: Page) => Promise<void>;
  /** What `body` does is left out of the video of the guide. */
  cut: <T>(body: () => Promise<T>) => Promise<T>;
  allowErrors: (...patterns: RegExp[]) => void;
}

interface Internal {
  time: {
    now: () => number;
    skip(ms: number, meanwhile: () => Promise<unknown>): Promise<void>;
    answer: (body: () => Promise<Response>) => Promise<Response>;
  };
  recorder: Recorder | DocsRecorder | null;
  errors: { seen: string[]; allowed: RegExp[] };
}

type Load = <T>(path: string) => Promise<T>;

interface WorkerFixtures {
  fake: Awaited<ReturnType<typeof startFakeServer>>;
  served: Site;
  /** Through Vite, for the glob imports of the app. */
  load: Load;
  bundle: (path: string) => Promise<{ code: string; files: Map<string, string> }>;
}

const root = join(import.meta.dirname, '../..');
const QUIET_MS = 200;
const START = Date.parse('2027-03-01T09:00:00Z');

// Both libraries carry on without the style they could not add.
const GOOGLE_STYLES =
  /Applying inline style violates .*Content Security Policy.*(accounts\.google\.com\/gsi|apis\.google\.com)/s;

// Chromium prints every failed answer, also the 401s and 404s that a client expects.
const EXPECTED_ANSWERS =
  /status of (401 .*https:\/\/www\.googleapis\.com\/|404 .*https:\/\/www\.googleapis\.com\/drive\/v3\/files\/)/;

export const test = base.extend<Fixtures & Internal & { site: Site }, Options & WorkerFixtures>({
  dist: ['dist', { option: true, scope: 'worker' }],
  record: [false, { option: true, scope: 'worker' }],

  fake: [
    async ({}, use) => {
      const fake = await startFakeServer();
      await use(fake);
      await fake.close();
    },
    { scope: 'worker' },
  ],
  served: [
    async ({ dist }, use) => {
      const served = await serveSite(join(root, dist));
      await use(served);
      await served.close();
    },
    { scope: 'worker' },
  ],
  load: [
    async ({}, use) => {
      const vite = await createServer({
        root: join(root, 'app'),
        appType: 'custom',
        logLevel: 'error',
        optimizeDeps: { noDiscovery: true },
        server: { middlewareMode: true, ws: false, watch: null },
      });
      await use((path) => vite.ssrLoadModule(path) as Promise<never>);
      await vite.close();
    },
    { scope: 'worker' },
  ],

  bundle: [
    async ({}, use) => {
      await use(async (path) => {
        const lib = { entry: join(root, path), formats: ['iife' as const], name: 'tested' };
        const o = {
          root,
          base: '/app/',
          configFile: false,
          logLevel: 'error',
          build: { lib, write: false },
        } as const;
        // The server of `load` leaves this at development, and Vite would build development code.
        process.env.NODE_ENV = 'production';
        const [made] = [await build(o)].flat();
        if (!made || !('output' in made)) throw new Error(`${path} was not built`);
        const [script, ...others] = made.output;
        const files = others.map(
          (file) =>
            [
              `/app/${file.fileName}`,
              file.type === 'chunk' ? file.code : Buffer.from(file.source).toString(),
            ] as const,
        );
        return { code: script.code, files: new Map(files) };
      });
    },
    { scope: 'worker' },
  ],

  site: async ({ served }, use) => {
    await use(served);
    served.restore();
  },

  time: async ({}, use) => {
    const startedAt = performance.now();
    let skipped = 0;
    let skipping: Promise<unknown> = Promise.resolve();
    let answering = 0;
    let answeredAt = 0;
    const busy = () => answering > 0 || performance.now() - answeredAt < QUIET_MS;
    // A jump past the time limit of a request would make the app give it up and wait to try again.
    async function quiet(): Promise<void> {
      while (busy()) await setTimeout(20);
    }
    await use({
      now: () => Math.round(START + skipped + performance.now() - startedAt),
      async skip(ms, meanwhile) {
        await quiet();
        skipping = meanwhile().finally(() => (skipped += ms));
        await skipping;
      },
      async answer(body) {
        // An answer from before the jump would tell a browser after it that its own clock is wrong.
        await skipping;
        answering += 1;
        try {
          return await body();
        } finally {
          answering -= 1;
          answeredAt = performance.now();
        }
      },
    });
  },

  google: async ({ fake, time }, use) => {
    class Google extends FakeGoogle {
      override handle(request: Request): Promise<Response> {
        return time.answer(() => super.handle(request));
      }
    }
    const google = new Google({ now: time.now });
    fake.use(google);
    await use(google);
    expect(fake.blocked, 'requests to hosts or methods that nobody modelled').toEqual([]);
  },

  errors: async ({}, use) => {
    const errors: Internal['errors'] = { seen: [], allowed: [GOOGLE_STYLES, EXPECTED_ANSWERS] };
    await use(errors);
    const unexpected = errors.seen.filter((text) => !errors.allowed.some((p) => p.test(text)));
    expect(unexpected, 'console errors').toEqual([]);
  },
  allowErrors: async ({ errors }, use) => {
    await use((...patterns) => void errors.allowed.push(...patterns));
  },

  recorder: async ({ record }, use, info) => {
    await use(
      record === 'docs' ? new DocsRecorder(info) : record === 'report' ? new Recorder(info) : null,
    );
  },

  person: async ({ browser, fake, google, site, time, errors, recorder }, use) => {
    const contexts: BrowserContext[] = [];
    await use(async (email) => {
      const user = google.user(email);
      const context = await browser.newContext({
        ignoreHTTPSErrors: true,
        proxy: { server: fake.proxy, bypass: 'localhost,127.0.0.1' },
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
      const page = await context.newPage();
      await recorder?.film(page, email.slice(0, email.indexOf('@')));
      return { user, context, page, app: new AppPage(page, user, site.origin, recorder !== null) };
    });
    await recorder?.finish();
    await Promise.all(contexts.map((context) => context.close()));
  },

  me: async ({ google, person }, use) => {
    google.user('sam@example.com', { name: 'Sam Rivers' });
    await use(await person('sam@example.com'));
  },
  context: async ({ me }, use) => use(me.context),
  page: async ({ me }, use) => use(me.page),
  app: async ({ me }, use) => use(me.app),

  seed: async ({ google, load }, use) => {
    const { seedVault } = await load<typeof import('@deedbox/app/test/seed.ts')>('/test/seed.ts');
    await use((person, spec, o) => seedVault(google, person.user, spec, o));
  },

  advance: async ({ browser, time }, use) => {
    await use(async (ms) => {
      const contexts = browser.contexts();
      const jump = () => Promise.all(contexts.map((c) => c.clock.fastForward(ms)));
      // `quiet` misses a save yet to send, and a save that runs out is repeated only after 30 s.
      const pages = contexts.flatMap((c) => c.pages());
      await betweenSaves(pages, () => time.skip(ms, jump));
    });
  },

  inPage: async ({ bundle, me, site }, use) => {
    await use(async (path) => {
      const { code, files } = await bundle(path);
      for (const [url, body] of files) {
        site.replace(url, body);
        if (url.endsWith('.css')) await me.page.addStyleTag({ url });
      }
      return me.page.evaluateHandle(`(() => { ${code}; return tested; })()`);
    });
  },

  chapter: async ({ me, recorder }, use) => {
    await use((title, body, page = me.page) =>
      base.step(title, () => (recorder ? recorder.chapter(title, page, body) : body())),
    );
  },
  film: async ({ recorder }, use) => {
    await use(async (page, name) => recorder?.film(page, name));
  },
  stopFilming: async ({ recorder }, use) => {
    await use(async (page) => {
      if (recorder instanceof DocsRecorder) await recorder.stop(page);
    });
  },
  cut: async ({ recorder }, use) => {
    await use((body) => (recorder instanceof DocsRecorder ? recorder.cut(body) : body()));
  },
  picture: async ({ me, recorder }, use) => {
    await use(async (name, { page = me.page, docs, of } = {}) =>
      recorder?.picture(name, of?.page() ?? page, { ...(docs && { docs }), ...(of && { of }) }),
    );
  },
});

export { expect };
