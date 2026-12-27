import type { Page } from '@playwright/test';
import { expect, test } from '../../support/fixtures.ts';

/** One page with this text, which a viewer can show and the fake can search. */
function pdf(...lines: string[]): string {
  const shown = lines.map((line) => `(${line}) Tj 0 -24 Td`).join(' ');
  const stream = `BT /F1 14 Tf 72 760 Td ${shown} ET`;
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>',
    `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
  ];
  let text = '%PDF-1.4\n';
  const offsets = objects.map((object, i) => {
    const at = text.length;
    text += `${i + 1} 0 obj\n${object}\nendobj\n`;
    return `${String(at).padStart(10, '0')} 00000 n \n`;
  });
  const size = objects.length + 1;
  const start = text.length;
  return `${text}xref\n0 ${size}\n0000000000 65535 f \n${offsets.join('')}trailer\n<< /Size ${size} /Root 1 0 R >>\nstartxref\n${start}\n%%EOF\n`;
}

const RIVERS = {
  name: 'Rivers household',
  pages: [
    { type: 'family.person', title: 'Sam Rivers', id: 'page-sam' },
    {
      type: 'family.person',
      title: 'José Rivers',
      id: 'page-jose',
      fields: { birthDate: '1984-06-12', phone: '+44 20 7946 0018' },
    },
    {
      type: 'insurance.home',
      title: 'Home insurance',
      id: 'page-home',
      fields: { insurer: 'Harbour Mutual', renewalDate: '2027-09-30', policyholder: 'Sam Rivers' },
      files: [
        {
          name: 'Policy schedule 2027.pdf',
          docType: 'insurance.policy',
          content: pdf('Harbour Mutual', 'The excess for storm damage is 250 pounds.'),
        },
        {
          name: 'Renewal letter.pdf',
          content: pdf('Harbour Mutual', 'Your cover renews on 30 September 2027.'),
        },
      ],
    },
    {
      type: 'contacts.company',
      title: 'Millbrook Plumbing',
      id: 'page-plumber',
      fields: { phone: '+44 20 7946 0220', email: 'office@millbrook.example' },
      notes: 'Looks after the boiler. Ask for Dana.',
    },
  ],
};

const option = (page: Page, name: string | RegExp) => page.getByRole('option', { name });

test('Find anything @report', async ({ app, chapter, me, page, picture, seed }) => {
  await seed(me, RIVERS);
  const palette = page.getByRole('dialog', { name: 'Search' });
  const search = async (text: string) => {
    await page.keyboard.press('Control+k');
    await expect(palette.getByRole('combobox')).toBeFocused();
    await page.keyboard.type(text, { delay: 60 });
  };

  await chapter('Start on Home', async () => {
    await app.open();
    await app.signIn();
    await expect(app.heading).toHaveText('Rivers household');
    await expect(page.getByRole('link', { name: 'Insurance 1 record' })).toBeVisible();
  });

  await chapter('Find a record by one of its details', async () => {
    await search('harbour');
    await expect(option(page, /^Home insurance/)).toHaveAttribute('aria-selected', 'true');
    await picture('Results as you type', { docs: 'results', of: palette });
    await page.keyboard.press('Enter');
    await expect(app.heading).toHaveText('Home insurance');
    await expect(app.heading).toBeFocused();
    await expect(palette).toBeHidden();
  });

  await chapter('Type a name without its accent', async () => {
    await search('jose');
    await expect(option(page, /^José Rivers/)).toBeVisible();
    await picture('An accent makes no difference');
    await page.keyboard.press('Enter');
    await expect(app.heading).toHaveText('José Rivers');
    await expect(app.heading).toBeFocused();
  });

  await chapter('Return to what was open before', async () => {
    await search('');
    const recent = page.getByRole('group', { name: 'Recent' }).getByRole('option');
    await expect(recent).toHaveText([/^José Rivers/, /^Home insurance/]);
    await picture('Recent records', { docs: 'recent', of: palette });
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('Enter');
    await expect(app.heading).toHaveText('Home insurance');
    await expect(app.heading).toBeFocused();
  });

  await chapter('Search inside documents', async () => {
    await search('storm');
    await expect(palette.getByText('No records or files match “storm”.')).toBeVisible();
    await option(page, 'Search inside documents for “storm”').click();
    const inside = page.getByRole('group', { name: 'Inside documents' }).getByRole('option');
    await expect(inside).toHaveText([/^Policy schedule 2027\.pdf/]);
    await picture('Found in the text of a document', { docs: 'inside', of: palette });
    await page.keyboard.press('Enter');
    await expect(app.heading).toHaveText('Policy schedule 2027.pdf');
    await expect(app.heading).toBeFocused();
    await expect(page.getByText('The excess for storm damage is 250 pounds.')).toBeAttached();
  });
});

test('has a screen of its own, which Back returns to @mobile', async ({ app, me, page, seed }) => {
  await seed(me, RIVERS);
  await app.open();
  await app.signIn();
  await expect(app.heading).toHaveText('Rivers household');
  const main = page.getByRole('navigation', { name: 'Main' }).filter({ visible: true });
  await main.getByRole('link', { name: 'Search' }).click();
  await expect(app.heading).toHaveText('Search');
  await app.axe();
  await page.getByRole('combobox', { name: 'Search records and files' }).fill('boiler');
  await expect(option(page, /^Millbrook Plumbing/)).toBeVisible();
  await app.axe();
  await option(page, /^Millbrook Plumbing/).click();
  await expect(app.heading).toHaveText('Millbrook Plumbing');
  await page.goBack();
  await expect(option(page, /^Millbrook Plumbing/)).toBeVisible();
  await page.getByRole('combobox').fill('');
  await expect(page.getByRole('group', { name: 'Recent' }).getByRole('option')).toHaveText([
    /^Millbrook Plumbing/,
  ]);
  const width = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
  expect(width).toBeLessThanOrEqual(0);
});
