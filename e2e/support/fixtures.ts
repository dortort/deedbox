import { join } from 'node:path';
import { setTimeout } from 'node:timers/promises';
import { expect, test as base } from '@playwright/test';
import type { BrowserContext, JSHandle, Page } from '@playwright/test';
import type { SeedRole, VaultSpec } from '@deedbox/app/test/seed.ts';
import type { VaultRef } from '@deedbox/app/src/vault/open.ts';
import { FakeGoogle } from '@deedbox/fake-google';
import type { FakeUser } from '@deedbox/fake-google';
import { startFakeServer } from '@deedbox/fake-google/server.ts';
import { build, createServer } from 'vite';
import { AppPage } from './app.ts';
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
  /** The build under test, relative to the repository. */
  dist: 'dist' | 'dist-full';
  /** Records videos and pictures into report/. */
  record: boolean;
}

export interface Fixtures {
  google: FakeGoogle;
  /** Opens a new browser for this person, not signed in. `page`, `context` and `app` belong to `me`. */
  person: (email: string) => Promise<Person>;
  /** Sam Rivers. */
  me: Person;
  app: AppPage;
  seed: (person: Person, spec: VaultSpec, o?: { as?: SeedRole }) => Promise<VaultRef>;
  /** Moves the clock of Google and of every open browser. */
  advance: (ms: number) => Promise<void>;
  /** Puts a module of the sources into `page`, for code that no screen uses yet. */
  inPage: <T>(path: string) => Promise<JSHandle<T>>;
  /** One step of a flow. A report shows its title and keeps a picture of `me` at its end. */
  chapter: (title: string, body: () => Promise<void>) => Promise<void>;
  /** One more picture for the report. */
  picture: (name: string, page?: Page) => Promise<void>;
  /** Console errors this test provokes. All others fail it. */
  allowErrors: (...patterns: RegExp[]) => void;
}

interface Internal {
  time: {
    now: () => number;
    skip(ms: number, meanwhile: () => Promise<unknown>): Promise<void>;
    /** Runs one answer of Google, outside of any jump. */
    answer: (body: () => Promise<Response>) => Promise<Response>;
  };
  recorder: Recorder | null;
  errors: { seen: string[]; allowed: RegExp[] };
}

type Load = <T>(path: string) => Promise<T>;

interface WorkerFixtures {
  fake: Awaited<ReturnType<typeof startFakeServer>>;
  served: Site;
  /** Loads a module of the app in Node, through Vite for its glob imports. */
  load: Load;
  /** One script that leaves the exports of a module in the variable `tested`, and its other files. */
  bundle: (path: string) => Promise<{ code: string; files: Map<string, string> }>;
}

const root = join(import.meta.dirname, '../..');
const QUIET_MS = 200;
const START = Date.parse('2027-03-01T09:00:00Z');

// Both libraries carry on without the style they could not add.
const GOOGLE_STYLES =
  /Applying inline style violates .*Content Security Policy.*(accounts\.google\.com\/gsi|apis\.google\.com)/s;

// Chromium prints every failed answer, also those that are how a client learns that its token has
// ended or that a file does not exist yet.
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
    await use(record ? new Recorder(info) : null);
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
      // The app repeats a save that ran out of time only after half a minute, and no test waits
      // that long. `quiet` does not notice one that has yet to send its first request.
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
    await use((title, body) =>
      base.step(title, () => (recorder ? recorder.chapter(title, me.page, body) : body())),
    );
  },
  picture: async ({ me, recorder }, use) => {
    await use(async (name, page = me.page) => recorder?.picture(name, page));
  },
});

export { expect };
