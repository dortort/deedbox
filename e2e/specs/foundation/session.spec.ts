import { setTimeout } from 'node:timers/promises';
import type { FakeGoogle } from '@deedbox/fake-google';
import { AppPage } from '../../support/app.ts';
import { expect, test } from '../../support/fixtures.ts';
import { readStorage } from '../../support/storage.ts';

const MINUTE = 60_000;

test.beforeEach(async ({ app, me, seed }) => {
  await seed(me, { name: 'Rivers household', inbox: [{ name: 'Scan 1.pdf' }] });
  await app.open();
  await app.signIn();
  await expect(app.heading).toHaveText('Rivers household');
});

function prefsOn(google: FakeGoogle) {
  const prefs = [...google.files.values()].find(({ name }) => name === 'prefs.json');
  return JSON.parse(new TextDecoder().decode(prefs?.content)) as {
    vaults: Record<string, { v: { lastOpenedAt: string } }>;
    ui?: object;
  };
}

/** When the preferences on Drive say that the household was last opened. */
function lastOpened(google: FakeGoogle): string {
  return Object.values(prefsOn(google).vaults)[0]?.v.lastOpenedAt ?? '';
}

test('Keep working renews the session before it ends', async ({ advance, app, page }) => {
  const keepWorking = page.getByRole('button', { name: 'Keep working' });
  await advance(50 * MINUTE);
  await expect(keepWorking).toBeHidden();
  await advance(6 * MINUTE);
  await expect(page.getByText('Your Google session ends in a few minutes.')).toBeVisible();
  await app.google(keepWorking);
  await expect(keepWorking).toBeHidden();
  await advance(30 * MINUTE);
  await expect(page.getByText('Google has ended this session.')).toBeHidden();
});

test('Reconnect sends what was written while the session was over', async ({
  advance,
  app,
  google,
  page,
}) => {
  const seeded = '2027-03-01T09:00:00.000Z';
  await expect.poll(() => lastOpened(google) > seeded).toBe(true);
  await advance(61 * MINUTE);
  await expect(page.getByText('Google has ended this session.')).toBeVisible();
  const before = lastOpened(google);
  // Opening a household is itself a change, in the preferences of this person.
  await page.reload();
  await expect(app.heading).toHaveText('Rivers household');
  const waiting = async () =>
    Object.entries(await readStorage(page))
      .filter(([key]) => key.startsWith('deedbox/outbox/'))
      .map(([, entry]) => entry)
      .join('\n');
  await expect.poll(waiting).toMatch(/"lastOpenedAt":"2027-03-01T10:/);
  expect(lastOpened(google)).toBe(before);

  await app.google(page.getByRole('button', { name: 'Reconnect' }));
  await expect.poll(() => lastOpened(google) > before).toBe(true);
});

test('a session that Google ends early asks to reconnect', async ({
  advance,
  app,
  google,
  me,
  page,
}) => {
  google.expireTokens(me.user);
  await advance(MINUTE);
  await app.google(page.getByRole('button', { name: 'Reconnect' }));
  await expect(page.getByText('Google has ended this session.')).toBeHidden();
});

test('says when the browser blocked the window of Google', async ({ advance, app, page }) => {
  await advance(61 * MINUTE);
  const reconnect = page.getByRole('button', { name: 'Reconnect' });
  await expect(reconnect).toBeEnabled();
  await page.evaluate(() => {
    const open = window.open.bind(window);
    // What a pop-up blocker leaves to the page.
    window.open = () => {
      window.open = open;
      return null;
    };
  });
  await reconnect.click();
  await expect(page.getByRole('alert')).toContainText('Your browser blocked the Google window.');
  await app.google(reconnect);
  await expect(reconnect).toBeHidden();
});

test('refuses another Google account for this household', async ({
  advance,
  app,
  context,
  google,
  page,
}) => {
  google.user('alex@example.com');
  await advance(61 * MINUTE);
  // Signed out of Google, so that its window asks for an account.
  await context.clearCookies();
  const reconnect = page.getByRole('button', { name: 'Reconnect' });
  await app.google(reconnect, { as: 'alex@example.com' });
  const problem = 'You chose another Google account. This household is open for sam@example.com.';
  await expect(page.getByRole('alert')).toHaveText(problem);
  await expect(app.heading).toHaveText('Rivers household');
  await app.google(reconnect, { as: 'sam@example.com' });
  await expect(reconnect).toBeHidden();
});

test('keeps the token out of every storage area, and leaves nothing behind after sign-out', async ({
  advance,
  app,
  me,
  page,
}) => {
  const asking = page.waitForRequest((r) => r.headers()['authorization'] !== undefined);
  await advance(MINUTE);
  const asked = await asking;
  const token = asked.headers()['authorization']?.replace('Bearer ', '') ?? '';
  expect(token).toMatch(/^ya29\./);
  await page.evaluate(() => navigator.serviceWorker.ready);

  const kept = JSON.stringify(await readStorage(page));
  expect(kept, 'the check reads what the cache has sealed').toContain('Scan 1.pdf');
  expect(kept, 'and the files of the service worker').toContain('caches/deedbox-files/app/');
  expect(kept).not.toContain(token);

  await app.signOut();
  await expect(app.heading).toHaveText('Your household’s records, in your own Drive');
  const left = await readStorage(page);
  const areas = Object.keys(left).filter((key) => !key.startsWith('caches/'));
  expect(areas.filter((key) => !/^localStorage\/deedbox\.(theme|ai)$/.test(key))).toEqual([]);
  const traces = JSON.stringify(left);
  for (const trace of [me.user.email, me.user.permissionId, 'Rivers', 'Scan 1', token]) {
    expect(traces).not.toContain(trace);
  }
  await page.reload();
  await expect(app.heading).toHaveText('Your household’s records, in your own Drive');
});

test('a save that is under way when the clock jumps still reaches Drive', async ({
  advance,
  google,
  page,
}) => {
  // Opening the household is a save too, and this lets it finish.
  await expect.poll(() => lastOpened(google) > '2027-03-01T09:00:00.000Z').toBe(true);
  await advance(0);
  const isHead = (url: URL) =>
    google.files.get(url.pathname.split('/').at(-1) ?? '')?.name === 'prefs.json' &&
    url.searchParams.has('fields');
  await page.route(isHead, async (route) => {
    // On its way for longer than `advance` waits for Google to be quiet.
    await setTimeout(1000);
    await route.continue();
  });
  const saving = page.waitForRequest((r) => isHead(new URL(r.url())));
  await page.getByRole('button', { name: 'Hide this list' }).click();
  await saving;
  // Past the time limit of the save, but not as far as the next look at the one before it.
  await advance(31_000);
  await expect.poll(() => prefsOn(google).ui).toBeDefined();
});

test('signing out in one tab signs out the others', async ({ advance, app, context, me, page }) => {
  const second = await context.newPage();
  const other = new AppPage(second, me.user, new URL(page.url()).origin);
  await other.open();
  await other.google(second.getByRole('button', { name: 'Reconnect' }));
  await expect(other.heading).toHaveText('Rivers household');

  await app.signOut();
  await expect(second.getByRole('button', { name: 'Continue with Google' })).toBeVisible();
  // Longer than the pause between two looks at the changes on Drive.
  await advance(31_000);
  const kept = async () =>
    Object.keys(await readStorage(second)).filter((key) => key.startsWith('deedbox'));
  expect(await kept()).toEqual([]);
  await expect(second.getByRole('button', { name: 'Continue with Google' })).toBeVisible();
});

test('asks for every permission again when one was unticked', async ({ person }) => {
  const alex = await person('alex@example.com');
  await alex.app.open();
  await alex.app.signIn({ untick: 'drive.appdata' });
  await expect(alex.page.getByRole('alert')).toContainText('needs every permission on the list');
  await alex.app.signIn();
  await expect(alex.app.heading).toHaveText('Create your household');
});
