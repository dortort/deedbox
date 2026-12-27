import type { FakeGoogle } from '@deedbox/fake-google';
import type { Page } from '@playwright/test';
import { samplePdf } from '@deedbox/app/src/preview/testing.ts';
import { expect, test } from '../../support/fixtures.ts';

const DAY = 86_400_000;

const HOUSEHOLD = {
  name: 'Rivers household',
  pages: [
    {
      type: 'family.person',
      title: 'Sam Rivers',
      fields: { birthDate: '1984-06-02', bloodType: 'O+', doctor: 'Dr Amara Osei' },
      files: [
        { name: 'Sam passport.pdf', docType: 'family.passport' },
        { name: 'Sam birth certificate.pdf', docType: 'family.birth-certificate' },
      ],
    },
    {
      type: 'family.person',
      title: 'Noor Rivers',
      id: 'noor',
      files: [{ name: 'Noor birth certificate.pdf', docType: 'family.birth-certificate' }],
    },
    {
      type: 'finance.checking',
      title: 'Joint account',
      fields: { institution: 'Harbour Bank', accountNumber: '31926819' },
      files: [{ name: 'February statement.pdf', docType: 'finance.statement' }],
    },
    {
      type: 'insurance.home',
      title: 'Mill Lane home policy',
      fields: { insurer: 'Harbour Mutual' },
      files: [{ name: 'Policy.pdf', docType: 'insurance.policy' }],
    },
    {
      type: 'property.real-estate',
      title: '12 Mill Lane',
      files: [{ name: 'Deed.pdf', docType: 'property.deed' }],
    },
  ],
};

const scoreOn = async (page: Page) => {
  const text = await page.getByText(/^Readiness score: \d+ of 100$/).textContent();
  return Number(/\d+/.exec(text ?? '')?.[0]);
};

function daysKept(google: FakeGoogle): string[] {
  const file = [...google.files.values()].find(({ name }) => name === 'score.json');
  const doc = JSON.parse(new TextDecoder().decode(file?.content)) as { snapshots?: object };
  return Object.keys(doc.snapshots ?? {});
}

test('Raise the readiness score @report @mobile', async ({
  advance,
  app,
  chapter,
  google,
  me,
  page,
  picture,
  seed,
}) => {
  // Seven chapters take their time when they are recorded.
  test.slow();
  await seed(me, HOUSEHOLD);
  const next = page.getByRole('region', { name: 'What to do next' });
  const row = (name: string) => next.getByRole('listitem').filter({ hasText: name });
  const rises = async (from: number) => {
    await expect.poll(() => scoreOn(page)).toBeGreaterThan(from);
    return scoreOn(page);
  };
  let score = 0;

  await chapter('See where the household stands', async () => {
    await app.open();
    await app.signIn();
    const card = page.getByRole('region', { name: 'Readiness score' });
    await expect(card.getByText(/^Next: /)).toBeVisible();
    await card.scrollIntoViewIfNeeded();
    await picture('The score on Home', { docs: 'home', of: card });
    await card.getByRole('link', { name: 'See what to do next' }).click();
    await expect(app.heading).toHaveText('Readiness score');
    score = await scoreOn(page);
    expect(score).toBeGreaterThan(0);
    await app.axe();
  });

  await chapter('Leave out what does not apply', async () => {
    await page.getByRole('button', { name: 'Answer the questions' }).click();
    const answers = {
      'married or in a registered': 'Yes',
      'depend on you': 'Yes',
      'work for an employer': 'Yes',
      'own a business': 'No',
      'pension or retirement': 'No',
      'mortgage or another loan': 'No',
      'private health insurance': 'No',
      'car or another vehicle': 'No',
      '2-Step Verification': 'Yes',
    };
    for (const [question, answer] of Object.entries(answers)) {
      const group = page.getByRole('group', { name: question });
      await group.getByText(answer, { exact: true }).click();
      await expect(group.getByRole('radio', { name: answer })).toBeChecked();
    }
    score = await rises(score);
    await picture('About your household', {
      docs: 'questions',
      of: page.getByRole('region', { name: 'About your household' }),
    });
    await app.axe();
  });

  await chapter('Add a record it suggests', async () => {
    await next.scrollIntoViewIfNeeded();
    await picture('What to do next', { docs: 'next', of: next });
    await next.getByRole('button', { name: /^Show all/ }).click();
    const will = row('A will or a trust');
    await will.getByRole('button', { name: 'Add record' }).click();
    await page.getByRole('menuitem', { name: 'Will' }).click();
    const dialog = page.getByRole('dialog', { name: 'Will' });
    await dialog.getByLabel('Name').fill('Will of Sam Rivers');
    await dialog.getByRole('button', { name: 'Create record' }).click();
    await expect(app.heading).toHaveText('Will of Sam Rivers');
    await app.goto('/readiness');
    score = await rises(score);
    await next.getByRole('button', { name: /^Show all/ }).click();
    await expect(row('A will or a trust')).toBeHidden();
  });

  await chapter('Add a missing passport', async () => {
    const passports = row('An identity document for everyone');
    await expect(passports).toContainText('Still missing for Noor Rivers');
    await passports.getByRole('button', { name: 'Add document' }).click();
    await picture('Which document it is');
    await page.getByRole('menuitem', { name: 'Passport' }).click();
    await expect(page.getByText(/go to Noor Rivers/)).toBeVisible();
    await page.getByLabel('Choose files').setInputFiles({
      name: 'Noor passport.pdf',
      mimeType: 'application/pdf',
      buffer: Buffer.from(samplePdf([{ title: 'Passport', lines: ['Noor Rivers'] }])),
    });
    await expect(
      page.getByRole('main').getByRole('link', { name: 'Noor passport.pdf' }),
    ).toBeVisible();
    await app.goto('/readiness');
    score = await rises(score);
  });

  await chapter('Hide a suggestion', async () => {
    await next.getByRole('button', { name: /^Show all/ }).click();
    const wishes = row('Your funeral wishes');
    await wishes.getByRole('button', { name: /^Hide/ }).click();
    await expect(wishes.getByRole('heading')).toBeHidden();
    await expect(next.getByText('1 hidden suggestion')).toBeVisible();
    expect(await scoreOn(page)).toBe(score);
    await app.axe();
  });

  await chapter('Look into an area', async () => {
    const areas = page.getByRole('region', { name: 'Areas' });
    await areas.getByText('People and identity').click();
    await expect(
      areas.getByRole('listitem').filter({ hasText: /^A birth certificate for everyone/ }),
    ).toContainText('Done');
    await areas.getByText('Work and business').click();
    await expect(
      areas.getByRole('listitem').filter({ hasText: /^A record for your business/ }),
    ).toContainText('Does not apply');
    await areas.scrollIntoViewIfNeeded();
    await app.axe();
  });

  await chapter('Come back later and see how far you got', async () => {
    await expect.poll(() => daysKept(google), { timeout: 15_000 }).toHaveLength(1);
    await advance(9 * DAY);
    await app.signIn();
    await expect.poll(() => daysKept(google), { timeout: 15_000 }).toHaveLength(2);
    const history = page.getByRole('region', { name: 'History' });
    await expect(history.getByRole('img', { name: / on 1 Mar 2027 to \d+ today$/ })).toBeVisible();
    await history.getByText('Show as a table').click();
    await expect(history.getByRole('rowheader')).toHaveText(['Today', '1 Mar 2027']);
    await history.scrollIntoViewIfNeeded();
    await picture('The score over time', { docs: 'history', of: history });
    await app.axe();
  });
});

test('a partial member has no readiness score', async ({ app, me, page, seed }) => {
  await seed(me, HOUSEHOLD, { as: 'partial-edit' });
  await app.open();
  await app.signIn();
  await expect(app.heading).toHaveText('Rivers household');
  await expect(page.getByText('Readiness score')).toHaveCount(0);
  await app.goto('/readiness');
  await expect(page.getByRole('main')).toContainText('Not shared with you');
});
