import { expect, test } from '../../support/fixtures.ts';
import { unbracketed, visibleText } from '../../support/visibleText.ts';

const EMAIL = 'pat@example.com';
const PAGE_ID = 'page-pat';

test('every screen takes its words from the messages @selfhosted', async ({
  advance,
  google,
  load,
  person,
  seed,
}) => {
  // What people type is bracketed too, so that everything outside brackets is a fault.
  google.user(EMAIL, { name: '[Pat] [Moss]' });
  google.user('new@example.com', { name: '[New]' });
  const pat = await person(EMAIL);
  const { app, page, user } = pat;
  await seed(pat, {
    name: '[Moss household]',
    pages: [{ type: 'family.person', title: '[Pat Moss]', id: PAGE_ID, notes: '[Notes]' }],
    inbox: [{ name: '[Scan 1].pdf' }],
  });
  await choosePseudoLocale();

  const expectBracketed = async (screen: string) => {
    const texts = await visibleText(page);
    const names = ['Deedbox', EMAIL, 'new@example.com', '[Scan 1].pdf'];
    expect.soft(unbracketed(texts, names), screen).toEqual([]);
  };

  await app.open();
  await app.signIn();
  await expect(app.heading).toHaveText('[Moss household]');
  const menu = await app.openMenu();
  await expect(menu).toContainText('[');
  await expectBracketed('home, with the menu');
  await page.keyboard.press('Escape');

  const { features } =
    await load<typeof import('@deedbox/app/src/features.ts')>('/src/features.ts');
  const routes = features.flatMap((feature) => feature.routes ?? []);
  // Only a screen that differs from the last one takes the focus, and the first path is this one.
  await app.goto('/somewhere/else');
  for (const { path } of routes) {
    await app.goto(path.replace(':pageId', PAGE_ID).replace(/:\w+/g, 'unknown'));
    await expectBracketed(path);
  }
  await app.goto('/there/is/nothing/here');
  await expectBracketed('an unknown address');
  await advance(56 * 60_000);
  await expect(page.getByRole('main').getByRole('button')).toBeVisible();
  await expectBracketed('a session about to end');
  await advance(10 * 60_000);
  await expectBracketed('a session that has ended');

  await (await app.openMenu()).getByRole('menuitem').last().click();
  await expect(page.getByRole('region')).toBeVisible();
  await expectBracketed('sign-in');
  await app.google(page.getByRole('main').getByRole('button'), { as: 'new@example.com' });
  await expect(page.getByRole('textbox')).toBeVisible();
  await expectBracketed('creating a household');

  async function choosePseudoLocale(): Promise<void> {
    const { openApp } = await load<typeof import('@deedbox/app/test/device.ts')>('/test/device.ts');
    const { testClock } =
      await load<typeof import('@deedbox/app/src/core/testing.ts')>('/src/core/testing.ts');
    const clock = testClock(await page.evaluate(() => Date.now()));
    const device = await openApp(google, user, { clock });
    await device.private.doc('prefs.json').edit((e) => e.set(['ui', 'locale'], 'en-XA'));
    const prefs = () => [...google.files.values()].find(({ name }) => name === 'prefs.json');
    await expect.poll(() => new TextDecoder().decode(prefs()?.content)).toContain('en-XA');
  }
});
