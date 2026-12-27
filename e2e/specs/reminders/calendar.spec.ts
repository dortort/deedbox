import { expect, test } from '../../support/fixtures.ts';

test('Reminders in Google Calendar @report @mobile', async ({
  advance,
  app,
  chapter,
  google,
  me,
  page,
  picture,
  seed,
}) => {
  test.setTimeout(90_000);
  await seed(me, {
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
  const main = page.getByRole('main');
  const renewal = main.getByRole('listitem').filter({ hasText: 'Policy renewal' });
  const calendars = () => google.calendars(me.user);
  const renewalDay = () =>
    calendars()[0]?.events.find(({ body }) => body['summary'] === 'Policy renewal')?.body['start'];

  await app.open();
  await app.signIn();

  await chapter(
    'The renewal date of a policy has brought a reminder, and Sam adds another',
    async () => {
      await app.goto('/p/home');
      const section = main.getByRole('region', { name: 'Reminders', exact: true });
      await expect(section.getByText('Policy renewal')).toBeVisible();
      await app.goto('/p/car');
      await section.getByRole('button', { name: 'Add reminder' }).click();
      const dialog = page.getByRole('dialog');
      await dialog.getByLabel('What to remember').fill('Pay the vehicle tax');
      await dialog.getByLabel('Date', { exact: true }).fill('2027-05-31');
      await dialog.getByLabel('Repeat').selectOption({ label: 'Every year' });
      await dialog.getByLabel('Notes').fill('By direct debit from the joint account');
      await dialog.getByRole('button', { name: 'Add reminder' }).click();
      await expect(section.getByText('Pay the vehicle tax')).toBeVisible();
    },
  );

  await chapter('Home offers to put the reminders into Google Calendar', async () => {
    await app.goto('/');
    const card = main.getByRole('region', { name: 'Calendar reminders' });
    await expect(card.getByRole('button', { name: 'Turn on' })).toBeVisible();
    await expect(card).toContainText('at the start of the day');
    await card.scrollIntoViewIfNeeded();
    await picture('Home offers the calendar', { docs: 'offer', of: card });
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
    await picture('The calendar is up to date', {
      docs: 'settings',
      of: main.getByRole('region', { name: 'Calendar reminders' }),
    });
    await app.axe();
  });

  await chapter('See the reminders in Google Calendar', async () => {
    await page.goto('https://calendar.google.com/');
    await expect(renewal).toContainText('2027-04-12');
    await expect(renewal).toContainText('Record: Home insurance');
    await expect(main).toContainText('Repeats: yearly');
  });

  await chapter(
    'The insurer moves the renewal to May, which Sam enters in the record',
    async () => {
      await app.open('/p/home');
      await app.signIn();
      const details = main.getByRole('region', { name: 'Details', exact: true });
      await details.getByRole('button', { name: 'Edit details' }).click();
      await details.getByLabel('Renewal date').fill('2027-05-14');
      await details.getByRole('button', { name: 'Done' }).click();
      const section = main.getByRole('region', { name: 'Reminders', exact: true });
      await expect(section.getByText('14 May 2027')).toBeVisible();
      await section.scrollIntoViewIfNeeded();
      await advance(4000);
      await expect.poll(renewalDay).toEqual({ date: '2027-05-14' });
    },
  );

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
    await picture('Deedbox asks before it deletes the calendar', { docs: 'turn-off', of: dialog });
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
