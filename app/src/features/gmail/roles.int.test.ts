import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { seedVault } from '../../../test/seed.ts';
import type { SeedRole } from '../../../test/seed.ts';
import { world } from '../../../test/world.ts';
import type { Feature } from '../../feature.ts';
import { saveRules } from '../../gmail/rules.ts';
import { connectGmail } from '../../google/gmailSessions.ts';
import { putAway } from './offered.ts';

let feature: Feature;
beforeAll(async () => {
  vi.stubEnv('VITE_GMAIL_IMPORT', 'on');
  ({ default: feature } = await import('./feature.ts'));
});
afterAll(() => vi.unstubAllEnvs());

it.each<[SeedRole, boolean]>([
  ['full', true],
  ['partial-edit', false],
  ['partial-view', false],
])('%s', async (as, isFull) => {
  const w = world();
  const pages = [{ type: 'insurance.home', title: 'Home' }];
  const seeded = await seedVault(w.google, w.person('ann'), { name: 'Rivers', pages }, { as });
  const v = await w.open(w.person('ann'), seeded);
  const { app } = v;
  const mailbox = w.google.user('ann@gmail.com');
  const connect = () =>
    connectGmail(app, undefined, async ({ scope }) => ({
      token: w.google.token(mailbox, [scope]),
      expiresIn: 3600,
      scopes: [scope],
    }));
  const shown = () =>
    feature.panels
      ?.filter((panel) => panel.when?.({ vault: v } as never) ?? true)
      .map(({ slot }) => slot);
  const settings = isFull ? ['settings.section'] : [];
  expect(shown()).toEqual(settings);
  // The runner keeps it from everybody who does not share the whole household.
  expect(feature.jobs?.map(({ needs = 'full' }) => needs)).toEqual(['full']);

  await saveRules(app, v.id, 'ann@gmail.com', {
    lookBack: { mode: 'years', years: 1 },
    list: { mode: 'block', senders: [] },
  });
  expect(shown()).toEqual(isFull ? ['settings.section', 'home.card'] : []);
  if (!isFull) return;
  putAway.value = [v.id];
  expect(shown()).toEqual(settings);
  putAway.value = [];

  await connect();
  expect(shown()).toEqual(settings);
  w.google.deliverMail(mailbox, {
    id: 'a',
    from: 'bills@water.example',
    subject: 'Bill',
    date: new Date(w.clock.now() - 60_000).toISOString(),
    attachments: [
      {
        filename: 'bill.pdf',
        mimeType: 'application/pdf',
        data: new TextEncoder().encode('%PDF-1.7'),
      },
    ],
  });
  await feature.jobs?.[0]?.run(v, new AbortController().signal);
  expect([...v.model.files.value.values()]).toMatchObject([
    { status: 'inbox', item: { name: 'bill.pdf' } },
  ]);
  // Google closes the mailbox after an hour. Another click is needed then, but not at once.
  w.google.expireTokens(mailbox);
  expect(shown()).toEqual(settings);
  await w.clock.advance(61 * 60_000);
  expect(shown()).toEqual(settings);
  await app.auth.signIn('ann@example.com');
  expect(shown()).toEqual(['settings.section', 'home.card']);
});

it('is not there in a build without it', async () => {
  vi.resetModules();
  vi.stubEnv('VITE_GMAIL_IMPORT', 'off');
  const { default: without } = await import('./feature.ts');
  expect(without).toEqual({ id: 'gmail' });
});
