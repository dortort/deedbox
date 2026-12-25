import type { Page } from '@playwright/test';
import { expect, test } from '../../support/fixtures.ts';
import type { Person } from '../../support/fixtures.ts';
import { visibleText } from '../../support/visibleText.ts';

const MINUTE = 60_000;
const PRIVATE = /Rivers|sam@example|Passport|533380006/;
const HOUSE = 'Rivers household';

/** What the fingerprint reader of a device does. */
interface Reader {
  /** Whether the finger is the right one. */
  accept(yes: boolean): Promise<void>;
  /** As when somebody deletes the passkey in their password manager. */
  forget(): Promise<void>;
}

async function fitReader(page: Page, o: { secret: boolean }): Promise<Reader> {
  const devtools = await page.context().newCDPSession(page);
  await devtools.send('WebAuthn.enable');
  const { authenticatorId } = await devtools.send('WebAuthn.addVirtualAuthenticator', {
    options: {
      protocol: 'ctap2',
      ctap2Version: 'ctap2_1',
      transport: 'internal',
      hasResidentKey: true,
      hasUserVerification: true,
      hasPrf: o.secret,
      isUserVerified: true,
      automaticPresenceSimulation: true,
    },
  });
  return {
    async accept(isUserVerified) {
      await devtools.send('WebAuthn.setUserVerified', { authenticatorId, isUserVerified });
    },
    async forget() {
      await devtools.send('WebAuthn.clearCredentials', { authenticatorId });
    },
  };
}

const section = (page: Page) => page.getByRole('region', { name: 'App lock' });
const locked = (page: Page) => page.getByRole('heading', { name: 'Deedbox is locked' });
const unlock = (page: Page) => page.getByRole('button', { name: 'Unlock', exact: true });

async function turnOn({ app, page }: Person): Promise<void> {
  await app.goto('/settings');
  await section(page).getByRole('button', { name: 'Turn on App lock' }).click();
  await page.getByRole('button', { name: 'Create the passkey' }).click();
}

test.beforeEach(async ({ app, me, seed }) => {
  await seed(me, {
    name: HOUSE,
    pages: [
      {
        id: 'page-sam',
        type: 'family.person',
        title: 'Sam Rivers',
        files: [{ name: 'Passport.txt', docType: 'family.passport', content: 'Number 533380006' }],
      },
    ],
  });
  await app.open();
  await app.signIn();
  await expect(app.heading).toHaveText(HOUSE);
});

test('Lock the app on a shared device @report', async ({ advance, app, chapter, me, page }) => {
  // Seven chapters take their time when they are recorded.
  test.slow();
  await fitReader(page, { secret: true });

  await chapter('Turn on App lock in Settings', async () => {
    await app.goto('/settings');
    await section(page).scrollIntoViewIfNeeded();
    await app.axe();
    await section(page).getByRole('button', { name: 'Turn on App lock' }).click();
    await expect(page.getByRole('dialog', { name: 'Turn on App lock' })).toBeVisible();
    await app.axe();
  });

  await chapter('The device makes a passkey, and only it opens the copy kept here', async () => {
    await page.getByRole('button', { name: 'Create the passkey' }).click();
    await expect(section(page).getByText('App lock is on.')).toBeFocused();
    await expect(section(page).getByText('only your passkey opens it')).toBeVisible();
    await app.axe();
  });

  await chapter('Choose when Deedbox locks by itself', async () => {
    const minutes = section(page).getByLabel('Lock when I have not used Deedbox for');
    await minutes.selectOption({ label: '15 minutes' });
    await section(page).getByLabel('Also lock a minute after I leave Deedbox').check();
  });

  await chapter('Lock it before you hand the device to somebody else', async () => {
    await app.goto('/');
    const menu = await app.openMenu();
    await menu.getByRole('menuitem', { name: 'Lock' }).click();
    await expect(locked(page)).toBeVisible();
    await expect(unlock(page)).toBeVisible();
    const text = (await visibleText(page)).join('\n');
    expect(text).not.toMatch(PRIVATE);
    await app.axe();
  });

  await chapter('Your passkey brings everything back', async () => {
    await unlock(page).click();
    await expect(app.heading).toHaveText(HOUSE);
    await expect(app.heading).toBeFocused();
  });

  await chapter('After 15 minutes without use it locks by itself', async () => {
    await advance(10 * MINUTE);
    await page.mouse.move(20, 20);
    await page.mouse.move(40, 40);
    await advance(10 * MINUTE);
    await expect(app.heading).toHaveText(HOUSE);
    await advance(16 * MINUTE);
    await expect(locked(page)).toBeVisible();
  });

  await chapter('If you lose the passkey, start again from your Google Drive', async () => {
    await page.getByRole('button', { name: 'I cannot unlock it' }).click();
    await expect(page.getByRole('dialog', { name: 'Start again on this device?' })).toBeVisible();
    await app.axe();
    await page.getByRole('button', { name: 'Delete and sign in' }).click();
    await expect(page.getByRole('button', { name: 'Continue with Google' })).toBeVisible();
    await app.signIn();
    await expect(app.heading).toHaveText(HOUSE);
    await me.app.goto('/settings');
    await expect(section(page).getByRole('button', { name: 'Turn on App lock' })).toBeVisible();
  });
});

/** The databases of this origin as anybody can read them who gets at the browser's data. */
function rawDatabases(page: Page): Promise<string> {
  return page.evaluate(async () => {
    // oxlint-disable-next-line unicorn/consistent-function-scoping -- all of it is sent to the page
    const settled = <T>(request: IDBRequest<T>) =>
      new Promise<T>((resolve, reject) => {
        request.addEventListener('success', () => resolve(request.result));
        request.addEventListener('error', () => reject(request.error ?? new Error('failed')));
      });
    let text = '';
    for (const { name = '' } of await indexedDB.databases()) {
      const db = await settled(indexedDB.open(name));
      for (const store of db.objectStoreNames) {
        const values = await settled(db.transaction(store).objectStore(store).getAll());
        text += JSON.stringify(values, (_, value: unknown) => {
          if (value instanceof CryptoKey) return 'a usable key';
          return value instanceof ArrayBuffer ? new TextDecoder().decode(value) : value;
        });
      }
      db.close();
    }
    return text;
  });
}

test('while it is locked, the browser holds nothing that opens the copy @mobile', async ({
  app,
  me,
  page,
}) => {
  await fitReader(page, { secret: true });
  expect(await rawDatabases(page)).toContain('a usable key');
  await turnOn(me);
  await expect(section(page).getByText('App lock is on.')).toBeVisible();
  await app.axe();
  await page.reload();
  await expect(locked(page)).toBeVisible();
  const raw = await rawDatabases(page);
  expect(raw).not.toContain('a usable key');
  expect(raw).not.toMatch(PRIVATE);

  // As the service worker leaves it when another app shares a file.
  await page.evaluate(
    () =>
      new Promise<void>((resolve) => {
        indexedDB.open('deedbox-incoming').addEventListener('success', ({ target }) => {
          const db = (target as IDBOpenDBRequest).result;
          const tx = db.transaction('files', 'readwrite');
          const createdAt = new Date().toISOString();
          const parts = [new Blob(['Gas bill'], { type: 'text/plain' })];
          tx.objectStore('files').put({ id: 's1', kind: 'shared', createdAt, meta: {}, parts });
          tx.addEventListener('complete', () => {
            db.close();
            resolve();
          });
        });
      }),
  );
  await page.reload();
  await expect(page.getByText('1 shared file is waiting.')).toBeVisible();
  await app.axe();
  await unlock(page).click();
  await expect(app.heading).toBeVisible();
  await expect.poll(() => rawDatabases(page)).not.toContain('"id":"s1"');
});

test('where a passkey cannot encrypt, it says so and still asks', async ({ app, me, page }) => {
  const reader = await fitReader(page, { secret: false });
  await turnOn(me);
  const dialog = page.getByRole('dialog', { name: 'Only a screen lock is possible here' });
  await expect(dialog.getByText('That is not encryption.')).toBeVisible();
  await app.axe();
  await dialog.getByRole('button', { name: 'Use the screen lock' }).click();
  await expect(section(page).getByText('it is a screen lock and not encryption')).toBeVisible();

  await page.reload();
  await expect(locked(page)).toBeVisible();
  await reader.accept(false);
  await unlock(page).click();
  await expect(page.getByText('That did not unlock Deedbox.')).toBeVisible();
  await app.axe();
  await reader.accept(true);
  await unlock(page).click();
  await expect(page.getByRole('heading', { name: 'Settings' })).toBeFocused();

  await reader.accept(false);
  await section(page).getByRole('button', { name: 'Turn off' }).click();
  await expect(section(page).getByText('App lock is still on')).toBeVisible();
  await reader.accept(true);
  await section(page).getByRole('button', { name: 'Turn off' }).click();
  await expect(section(page).getByText('App lock is off.')).toBeFocused();
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Settings' })).toBeVisible();
});

test('a lost passkey means starting again, in every tab', async ({ app, context, me, page }) => {
  const reader = await fitReader(page, { secret: true });
  await turnOn(me);
  await expect(section(page).getByText('App lock is on.')).toBeVisible();
  const other = await context.newPage();
  await other.goto(page.url());
  await expect(locked(other)).toBeVisible();

  await section(page).getByRole('button', { name: 'Lock now' }).click();
  await expect(unlock(page)).toBeVisible();
  await reader.forget();
  await unlock(page).click();
  await expect(page.getByText('That did not unlock Deedbox.')).toBeVisible();
  await page.getByRole('button', { name: 'I cannot unlock it' }).click();
  await page.getByRole('button', { name: 'Delete and sign in' }).click();
  for (const tab of [page, other]) {
    await expect(tab.getByRole('button', { name: 'Continue with Google' })).toBeVisible();
  }
  expect(await rawDatabases(page)).toBe('[]'.repeat(8));
  await app.open();
  await app.signIn();
  await expect(app.heading).toHaveText(HOUSE);
});

test('locks all tabs, and loses neither what was typed nor an upload under way', async ({
  app,
  context,
  google,
  me,
  page,
}) => {
  await fitReader(page, { secret: true });
  const other = await context.newPage();
  await other.goto(page.url());
  await expect(other.getByRole('heading', { name: HOUSE })).toBeVisible();
  await turnOn(me);
  await expect(section(page).getByText('App lock is on.')).toBeVisible();
  // It was open already, so it goes on without a question.
  await expect(other.getByRole('heading', { name: HOUSE })).toBeVisible();

  google.delay((r) => r.method === 'PUT', 4000);
  await app.goto('/add');
  await page
    .locator('input[type=file]')
    .first()
    .setInputFiles({
      name: 'Gas bill.pdf',
      mimeType: 'application/pdf',
      buffer: Buffer.from('%PDF-1.4'),
    });
  await app.goto('/p/page-sam');
  await page.getByRole('textbox', { name: 'Notes' }).fill('Renew in May.');
  const menu = await app.openMenu();
  await menu.getByRole('menuitem', { name: 'Lock' }).click();
  await expect(locked(page)).toBeFocused();
  await expect(locked(other)).toBeVisible();
  await expect(page.getByText('Something is still being saved, sent or exported.')).toBeVisible();
  await app.axe();

  // Whoever comes back in time finds everything as it was.
  await unlock(page).click();
  await expect(app.heading).toBeFocused();
  await expect(page.getByRole('textbox', { name: 'Notes' })).toHaveValue('Renew in May.');
  await page.keyboard.press('ControlOrMeta+k');
  await page.getByRole('combobox').fill('lock deedbox');
  await page.getByRole('option', { name: 'Lock Deedbox', exact: true }).click();
  await expect(page.getByText('Your passkey opens what Deedbox keeps')).toBeVisible();
  expect([...google.files.values()].map(({ name }) => name)).toContain('Gas bill.pdf');
  await unlock(page).click();
  await expect(page.getByRole('textbox', { name: 'Notes' })).toHaveValue('Renew in May.');
});
