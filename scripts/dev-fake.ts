import { chromium } from '@playwright/test';
import { join } from 'node:path';
import { createServer } from 'vite';
import { FakeGoogle } from '../fake-google/index.ts';
import type { FakeUser } from '../fake-google/index.ts';
import { startFakeServer } from '../fake-google/server.ts';
import { root } from './lib.ts';

const vite = await createServer({ root: join(root, 'app') });
await vite.listen();
const url = vite.resolvedUrls?.local[0];
if (!url) throw new Error('Vite is not listening');

const google = new FakeGoogle();
const fake = await startFakeServer();
fake.use(google);
const user = google.user('sam@example.com', { name: 'Sam Rivers' });
// Through Vite, because the vault code uses its glob imports.
const { seedVault } = (await vite.ssrLoadModule('/test/seed.ts')) as {
  seedVault: (google: FakeGoogle, user: FakeUser, spec: object) => Promise<unknown>;
};
await seedVault(google, user, {
  name: 'Rivers household',
  pages: [
    { type: 'family.person', title: 'Sam Rivers' },
    { type: 'insurance.home', title: 'Home insurance', files: [{ name: 'Policy.pdf' }] },
  ],
  inbox: [{ name: 'Scan 1.pdf' }],
});

const browser = await chromium.launch({
  headless: false,
  proxy: { server: fake.proxy, bypass: 'localhost' },
});
const context = await browser.newContext({ ignoreHTTPSErrors: true });
await (await context.newPage()).goto(url);
console.log(`${url} as ${user.email}. Close the browser to stop.`);

await new Promise((resolve) => browser.once('disconnected', resolve));
await Promise.all([fake.close(), vite.close()]);
