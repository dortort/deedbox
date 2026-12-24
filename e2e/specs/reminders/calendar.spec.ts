import { expect, test } from '../../support/fixtures.ts';

test('Reminders in Google Calendar @report @mobile', async ({
  advance,
  app,
  chapter,
  google,
  load,
  me,
  page,
  picture,
  seed,
}) => {
  test.setTimeout(90_000);
  const ref = await seed(me, {
    name: 'Rivers household',
    pages: [
      {
        type: 'insurance.home',
        title: 'Home insurance',
        id: 'home',
        fields: { insurer: 'Harbour Mutual', renewalDate: '2027-04-12' },
      },
      { type: 'property.vehicle', title: 'Volvo V60', id: 'car' },
    ],
  });
  /** Sam's phone, which has the same household open. */
  const changeOnPhone = async (renewalDate: string) => {
    const { openApp } = await load<typeof import('@deedbox/app/test/device.ts')>('/test/device.ts');
    const { testClock } =
      await load<typeof import('@deedbox/app/src/core/testing.ts')>('/src/core/testing.ts');
    const { openVault } =
      await load<typeof import('@deedbox/app/src/vault/open.ts')>('/src/vault/open.ts');
    const { editPage } =
      await load<typeof import('@deedbox/app/src/vault/ops/pages.ts')>('/src/vault/ops/pages.ts');
    const clock = testClock(await page.evaluate(() => Date.now()));
    const v = await openVault(await openApp(google, me.user, { clock }), ref);
    await editPage(v, 'home', (e) => {
      e.field('renewalDate', renewalDate);
      e.reminder('auto:renewal', {
        title: 'Policy renewal',
        due: renewalDate,
        notify: ['P7D', 'P0D'],
        repeat: 'NONE',
        notes: '',
        auto: 'renewal',
      });
    });
    await editPage(v, 'car', (e) =>
      e.reminder('tax', {
        title: 'Pay the vehicle tax',
        due: '2027-05-31',
        notify: ['P0D'],
        repeat: 'YEARLY',
        notes: 'By direct debit from the joint account',
        auto: null,
      }),
    );
    await v.docs.flush();
    v.feed.stop();
  };
  const main = page.getByRole('main');
  const renewal = main.getByRole('listitem').filter({ hasText: 'Policy renewal' });
  const calendars = () => google.calendars(me.user);
  const renewalDay = () =>
    calendars()[0]?.events.find(({ body }) => body['summary'] === 'Policy renewal')?.body['start'];
  await changeOnPhone('2027-04-12');

  await app.open();
  await app.signIn();

  await chapter('Home offers to put the reminders into Google Calendar', async () => {
    const card = main.getByRole('region', { name: 'Calendar reminders' });
    await expect(card.getByRole('button', { name: 'Turn on' })).toBeVisible();
    await expect(card).toContainText('at the start of the day');
    await card.scrollIntoViewIfNeeded();
    await app.axe();
  });

  await chapter('Turn it on, and let Google make a calendar for it', async () => {
    const card = main.getByRole('region', { name: 'Calendar reminders' });
    await app.google(card.getByRole('button', { name: 'Turn on' }));
    await expect(page.getByText('Calendar reminders are on')).toBeVisible();
    await expect(card).toBeHidden();
  });

  await chapter('Settings show that the calendar is up to date', async () => {
    await app.goto('/settings');
    const status = main.getByText(/^Last updated/);
    await status.scrollIntoViewIfNeeded();
    await expect(main).toContainText('calendar “Rivers household reminders”');
    await expect.poll(() => calendars()[0]?.events.length).toBe(2);
    await app.axe();
  });

  await chapter('See the reminders in Google Calendar', async () => {
    await page.goto('https://calendar.google.com/');
    await expect(renewal).toContainText('2027-04-12');
    await expect(renewal).toContainText('Record: Home insurance');
    await expect(main).toContainText('Repeats: yearly');
  });

  await chapter('The insurer moves the renewal to May, which Sam enters on the phone', async () => {
    await app.open('/p/home');
    await app.signIn();
    await expect(main).toContainText('12 Apr 2027');
    await changeOnPhone('2027-05-14');
    await advance(31_000);
    await expect(main).toContainText('14 May 2027');
    await advance(4000);
    await expect.poll(renewalDay).toEqual({ date: '2027-05-14' });
  });

  await chapter('The event in Google Calendar has moved with it', async () => {
    await page.goto('https://calendar.google.com/');
    await expect(renewal).toHaveCount(1);
    await expect(renewal).toContainText('2027-05-14');
    expect(calendars()[0]?.events).toHaveLength(2);
  });

  await chapter('Turn it off, which deletes the calendar', async () => {
    await app.open('/settings');
    await app.signIn();
    await main.getByRole('button', { name: 'Turn off…' }).click();
    const dialog = page.getByRole('dialog');
    await expect(dialog).toContainText('“Rivers household reminders”');
    await picture('Deedbox asks before it deletes the calendar');
    await app.axe();
    await dialog.getByRole('button', { name: 'Delete calendar' }).click();
    await expect(page.getByText('Calendar reminders are off.')).toBeVisible();
    await expect(main.getByRole('button', { name: 'Turn on' })).toBeVisible();
  });

  await chapter('Nothing is left in Google Calendar', async () => {
    await page.goto('https://calendar.google.com/');
    await expect(main).toContainText('No other calendars.');
  });
  expect(calendars()).toEqual([]);
});
