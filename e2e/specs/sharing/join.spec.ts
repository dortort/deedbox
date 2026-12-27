import type { ScopeItem } from '@deedbox/app/src/vault/formats.ts';
import { expect, test } from '../../support/fixtures.ts';
import { invite, pick } from './joinInvite.ts';

const RECORD: ScopeItem = { kind: 'page', id: 'will', access: 'edit' };
const HOUSEHOLD = {
  name: 'Rivers household',
  pages: [
    { type: 'legal.will', title: 'Last will', id: 'will', files: [{ name: 'Will.pdf' }] },
    { type: 'family.person', title: 'Pat Rivers', files: [{ name: 'Passport.pdf' }] },
  ],
};

test('an invited person picks what was shared, and the owner what they add @mobile @docs', async ({
  advance,
  app,
  chapter,
  cut,
  google,
  load,
  me,
  page,
  person,
  picture,
  seed,
}) => {
  test.slow();
  const ref = await seed(me, HOUSEHOLD);
  const ann = await person('ann@example.com');
  const now = await page.evaluate(() => Date.now());
  const what = { role: 'partial' as const, scope: [RECORD] };
  const path = await invite({ google, load, now }, ref, me.user, ann.user, what);
  const main = ann.page.getByRole('main');

  await chapter(
    'Open the link of the invitation',
    async () => {
      await ann.app.open(path);
      await expect(ann.app.heading).toHaveText('Join a household');
      await expect(main).toContainText('Sign in as ann@example.com');
      await picture('Which address was invited', { docs: 'join', of: main });
      await ann.app.axe();
    },
    ann.page,
  );

  await chapter(
    'Sign in with that address and choose the invitation',
    async () => {
      await ann.app.signIn();
      const invitation = ann.page.getByRole('button', { name: 'Choose the invitation' });
      await expect(invitation).toBeVisible();
      await ann.app.axe();
      expect(await cut(() => pick(ann.page, invitation))).toEqual([
        `${ann.user.permissionId}.json`,
      ]);
      await expect(ann.app.heading).toHaveText('Join Rivers household');
      await expect(
        ann.page.getByRole('heading', { name: 'Step 2: Give access to the documents' }),
      ).toBeFocused();
      await picture('The second step', { docs: 'documents', of: main });
      await ann.app.axe();
    },
    ann.page,
  );

  await chapter(
    'Give access to the documents, stop halfway and come back',
    async () => {
      // One is left out, and the tab is closed.
      const documents = ann.page.getByRole('button', { name: 'Choose the documents' });
      const offered = await cut(() => pick(ann.page, documents, (name) => name !== 'Will.pdf'));
      expect(offered.toSorted()).toEqual(['Last will', 'Will.pdf', 'page.json']);
      await expect(main.getByText('2 of 3 items')).toBeVisible();
      await ann.page.reload();
      await ann.app.google(ann.page.getByRole('button', { name: 'Reconnect' }));
      await expect(main.getByText('2 of 3 items')).toBeVisible();
      // The steps ask for it already.
      await expect(ann.page.getByText(/needs? access/)).toHaveCount(0);
      await picture('Two of three items', { docs: 'halfway', of: main });
      await ann.app.axe();
    },
    ann.page,
  );

  await chapter(
    'Choose the rest, and the household opens',
    async () => {
      const rest = ann.page.getByRole('button', { name: 'Choose the rest' });
      expect(await cut(() => pick(ann.page, rest))).toEqual(['Will.pdf']);
      await expect(ann.app.heading).toHaveText('Rivers household');
      await expect(ann.page.getByText(/needs? access/)).toHaveCount(0);
      await ann.app.goto('/p/will');
      await expect(ann.app.heading).toHaveText('Last will');
      await expect(main.getByText('Will.pdf').first()).toBeVisible();
    },
    ann.page,
  );

  const codicil = { name: 'Codicil.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF') };
  await chapter(
    'Ann adds a document',
    async () => {
      await app.open();
      await app.signIn();
      await expect(app.heading).toHaveText('Rivers household');
      await expect(page.getByText(/needs? access/)).toHaveCount(0);

      await main.getByRole('link', { name: 'Add files' }).first().click();
      await ann.page.getByLabel('Choose files').setInputFiles(codicil);
      await ann.app.goto('/p/will');
      await expect(main.getByText('Codicil.pdf').first()).toBeVisible();
      const manifest = () =>
        [...google.files.values()].find(({ name }) => name === `${ann.user.permissionId}.json`);
      const added = () => [...google.files.values()].find(({ name }) => name === codicil.name)?.id;
      await expect
        .poll(() => new TextDecoder().decode(manifest()?.content), { timeout: 15_000 })
        .toContain(added());
    },
    ann.page,
  );

  await chapter('The owner gives Deedbox access to it', async () => {
    await advance(31_000);
    await expect(page.getByText('1 item needs access.')).toBeVisible();
    await picture('An item needs access', { docs: 'needs-access' });
    await app.axe();
    const give = page.getByRole('button', { name: 'Give access' });
    expect(await cut(() => pick(page, give))).toEqual(['Codicil.pdf']);
    await expect(page.getByText('1 item needs access.')).toHaveCount(0);
    await app.goto('/p/will');
    await expect(page.getByRole('main').getByText('Codicil.pdf').first()).toBeVisible();
  });
});

test('a full member joins with everything there is', async ({
  google,
  load,
  me,
  page,
  person,
  seed,
}) => {
  const ref = await seed(me, HOUSEHOLD);
  const ann = await person('ann@example.com');
  const now = await page.evaluate(() => Date.now());
  const path = await invite({ google, load, now }, ref, me.user, ann.user, {
    role: 'full',
    scope: [],
  });
  await ann.app.open(path);
  await ann.app.signIn();
  await pick(ann.page, ann.page.getByRole('button', { name: 'Choose the invitation' }));
  await pick(ann.page, ann.page.getByRole('button', { name: 'Choose the documents' }));
  await expect(ann.app.heading).toHaveText('Rivers household');
  await expect(ann.page.getByText(/needs? access/)).toHaveCount(0);
  await ann.app.goto('/activity');
  await expect(ann.app.heading).toHaveText('Activity');
});

test('the wrong account is told which one was invited, and can change', async ({
  google,
  load,
  me,
  page,
  person,
  seed,
}) => {
  const ref = await seed(me, HOUSEHOLD);
  google.user('bo@example.com', { name: 'Bo' });
  const ann = await person('ann@example.com');
  const now = await page.evaluate(() => Date.now());
  const what = { role: 'partial' as const, scope: [RECORD] };
  const path = await invite({ google, load, now }, ref, me.user, ann.user, what);

  await ann.app.open(path);
  await ann.app.signIn({ as: 'bo@example.com' });
  await expect(ann.app.heading).toHaveText('This invitation is for ann@example.com');
  await expect(ann.page.getByRole('main')).toContainText('You are signed in as bo@example.com');
  await ann.app.axe();
  await ann.page.getByRole('button', { name: 'Continue as bo@example.com' }).click();
  await ann.page.getByRole('button', { name: 'Choose the invitation' }).click();
  const picker = ann.page.frameLocator('iframe[src*="docs.google.com"]');
  await expect(picker.getByText('No documents.')).toBeVisible();
  await picker.getByRole('button', { name: 'Cancel' }).click();
  await expect(ann.page.getByText('Nothing was chosen in Google’s window.')).toBeVisible();
  await ann.app.axe();
  await ann.app.google(ann.page.getByRole('button', { name: 'Sign in as ann@example.com' }));
  await expect(ann.page.getByRole('button', { name: 'Choose the invitation' })).toBeVisible();
  await expect(ann.page.getByText('Nothing was chosen in Google’s window.')).toHaveCount(0);
});

test('there are other ways when Google’s window does not help', async ({
  google,
  load,
  me,
  page,
  person,
  seed,
}) => {
  const ref = await seed(me, HOUSEHOLD);
  const ann = await person('ann@example.com');
  const now = await page.evaluate(() => Date.now());
  const what = { role: 'partial' as const, scope: [RECORD] };
  const path = await invite({ google, load, now }, ref, me.user, ann.user, what);
  await ann.app.open(path);
  await ann.app.signIn();
  await pick(ann.page, ann.page.getByRole('button', { name: 'Choose the invitation' }));

  await ann.page.getByRole('button', { name: 'Google’s window does not help?' }).click();
  const dialog = ann.page.getByRole('dialog', { name: 'Give access another way' });
  await expect(dialog.getByText('Right-click them, choose “Open with”')).toBeVisible();
  const folder = [...google.files.values()].find(({ name }) => name === 'Last will')?.id;
  await expect(dialog.getByRole('link', { name: 'Shared folder 1' })).toHaveAttribute(
    'href',
    `https://drive.google.com/drive/folders/${folder}`,
  );
  await ann.app.axe();
  const browse = dialog.getByRole('button', { name: 'Look through the folder instead' });
  expect((await pick(ann.page, browse)).toSorted()).toEqual(['Will.pdf', 'page.json']);
  await expect(ann.page.getByText('2 of 3 items')).toBeVisible();
  await ann.page.getByRole('button', { name: 'Open the household now' }).click();
  await expect(ann.app.heading).toHaveText('Rivers household');
  await expect(ann.page.getByText('1 item needs access.')).toBeVisible();
  await ann.app.goto('/p/will');
  await expect(ann.app.heading).toHaveText('Last will');
});

test('with access to the whole Drive the link opens the household at once @selfhosted', async ({
  google,
  load,
  me,
  page,
  person,
  seed,
}) => {
  const ref = await seed(me, HOUSEHOLD);
  const ann = await person('ann@example.com');
  const now = await page.evaluate(() => Date.now());
  const what = { role: 'partial' as const, scope: [RECORD] };
  const path = await invite({ google, load, now }, ref, me.user, ann.user, what);
  const asked: string[] = [];
  ann.page.on('request', (r) => asked.push(r.url()));

  await ann.app.open(path);
  await ann.app.signIn();
  await expect(ann.app.heading).toHaveText('Rivers household');
  await ann.app.goto('/p/will');
  await expect(ann.app.heading).toHaveText('Last will');
  await expect(ann.page.getByRole('main').getByText('Will.pdf').first()).toBeVisible();
  await expect(ann.page.getByText(/needs? access/)).toHaveCount(0);
  expect(asked.filter((url) => /apis\.google\.com|docs\.google\.com/.test(url))).toEqual([]);

  // Somebody it was not meant for learns that much and no more.
  google.user('bo@example.com', { name: 'Bo' });
  const bo = await person('bo@example.com');
  await bo.app.open(path.split('?')[0] ?? '');
  await bo.app.signIn();
  await expect(bo.app.heading).toHaveText('Deedbox cannot open this invitation');
  await bo.app.axe();
});

test('somebody with a household of their own joins another, leaves it and comes back @mobile', async ({
  google,
  load,
  me,
  page,
  person,
  seed,
}) => {
  const ref = await seed(me, HOUSEHOLD);
  const ann = await person('ann@example.com');
  await seed(ann, { name: 'Moss household' });
  const now = await page.evaluate(() => Date.now());
  const path = await invite({ google, load, now }, ref, me.user, ann.user, {
    role: 'full',
    scope: [],
  });
  await ann.app.open();
  await ann.app.signIn();
  await expect(ann.app.heading).toHaveText('Moss household');

  await ann.app.goto(path);
  await pick(ann.page, ann.page.getByRole('button', { name: 'Choose the invitation' }));
  await pick(ann.page, ann.page.getByRole('button', { name: 'Choose the documents' }));
  await expect(ann.app.heading).toHaveText('Rivers household');

  const dialog = ann.page.getByRole('dialog', { name: 'Switch household' });
  const households = async () => {
    const menu = await ann.app.openMenu();
    await menu.getByRole('menuitem', { name: 'Switch household' }).click();
    await expect(dialog.getByRole('listitem').first()).toBeVisible();
    await expect(dialog.getByText('Looking for your households')).toHaveCount(0);
    const names = await dialog.getByRole('listitem').allInnerTexts();
    await ann.page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);
    return names.map((text) => text.replaceAll(/\s+/g, ' ').trim());
  };
  expect(await households()).toEqual([
    'Rivers household Full access Open now',
    expect.stringMatching(/^Moss household Owner, last opened/),
  ]);

  await ann.app.goto('/settings');
  await ann.page.getByRole('button', { name: 'Leave household' }).click();
  await ann.page
    .getByRole('dialog', { name: 'Leave “Rivers household”?' })
    .getByRole('button', { name: 'Leave household' })
    .click();
  await ann.page.getByRole('main').getByRole('button', { name: 'Moss household' }).click();
  await expect(ann.app.heading).toHaveText('Moss household');
  expect(await households()).toEqual(['Moss household Owner Open now']);

  // Google remembers what was picked, so the link leads straight in.
  await ann.app.goto(path);
  await expect(ann.app.heading).toHaveText('Rivers household');
  expect(await households()).toEqual([
    'Rivers household Full access Open now',
    expect.stringMatching(/^Moss household Owner, last opened/),
  ]);
});
