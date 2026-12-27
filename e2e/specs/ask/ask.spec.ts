import { samplePdf } from '@deedbox/app/src/preview/testing.ts';
import { anthropicAnswer, routeAi } from '../../support/aiHosts.ts';
import type { AiRequest } from '../../support/aiHosts.ts';
import { AiSettings } from '../../support/aiSettings.ts';
import { expect, test } from '../../support/fixtures.ts';
import { calls, idOf, messagesOf, says } from './model.ts';

const NUMBER = '533380006';
const household = {
  name: 'Rivers household',
  pages: [
    {
      id: 'rosa',
      type: 'family.person',
      title: 'Rosa Rivers',
      fields: { passportNumber: NUMBER, birthPlace: 'Vigo', passportExpires: '2027-05-14' },
      files: [
        {
          name: 'Rosa passport.pdf',
          docType: 'family.passport',
          content: samplePdf([
            // Enough words, or it would be taken for a scan and recognised for many seconds.
            { title: 'Passport', lines: ['Rosa Rivers', 'Issued by the passport office in Vigo'] },
            { title: 'Details', lines: [`Passport no. ${NUMBER}`, 'Date of expiry 14 May 2027'] },
          ]),
        },
      ],
    },
    { type: 'insurance.home', title: 'Mill Lane home policy', fields: { insurer: 'Harbour' } },
  ],
};

const TITLE = 'Papers to find';
/** An answer takes several rounds, each with requests of its own. */
const ANSWER = { timeout: 20_000 };

/** Looks things up like a real model would, but always gives the same answers. */
function reply(request: AiRequest): object {
  const texts = messagesOf(request);
  const asked = texts.findLastIndex(
    (text) => !text.startsWith('<result') && !text.startsWith('{"calls'),
  );
  const question = texts[asked] ?? '';
  const told = texts.slice(asked + 1);
  const file = idOf('file', 'Rosa passport\\.pdf', told);
  if (question.includes('expire')) {
    if (told.length === 0) return calls({ tool: 'search', argument: 'passport', page: 0 });
    if (!told.join().includes('Date of expiry')) {
      return calls(
        { tool: 'get_page', argument: 'rosa', page: 0 },
        { tool: 'read_file', argument: file, page: 2 },
      );
    }
    const citations = [
      { id: file, page: 2 },
      { id: 'rosa', page: 0 },
    ];
    return says('Rosa’s passport expires on **14 May 2027**, in about ten weeks.', { citations });
  }
  if (question.includes('missing')) {
    if (told.length === 0) return calls({ tool: 'list_gaps', argument: 'rosa', page: 0 });
    return says('For Rosa these are missing:\n\n- Birth certificate\n- National ID', {
      citations: [{ id: 'rosa', page: 0 }],
    });
  }
  if (question.includes('checklist')) {
    return says('Here is a list you can work through.', {
      checklists: [{ title: TITLE, items: ['Order a birth certificate', 'Scan the national ID'] }],
    });
  }
  return { ok: true };
}

test('Ask a question and follow its source @report @mobile', async ({
  app,
  chapter,
  fake,
  me,
  page,
  picture,
  seed,
}) => {
  test.slow();
  await seed(me, household);
  const recognised: string[] = [];
  page.on('request', (r) => {
    if (r.url().includes('/vendor/tesseract/')) recognised.push(r.url());
  });
  const requests = routeAi(fake, 'api.anthropic.com', (r) =>
    anthropicAnswer(
      JSON.stringify(r.body).includes('tests the connection') ? { ok: true } : reply(r),
    ),
  );
  const main = page.getByRole('main');
  const box = page.getByLabel('Your question');
  const ask = async (question: string) => {
    await box.fill(question);
    await main.getByRole('button', { name: 'Ask', exact: true }).click();
  };

  await chapter('Choose what answers', async () => {
    await app.open('/ask');
    await app.signIn();
    const card = page.getByRole('region', { name: 'Choose what answers your questions' });
    await expect(card.getByRole('listitem')).toHaveCount(3);
    await app.axe();
    await picture('Three ways to get answers', { docs: 'choose', of: card });
    await card.getByRole('link', { name: 'Choose in Settings' }).click();
    const settings = new AiSettings(page, app);
    await picture('The services in Settings', { docs: 'ai-services', of: settings.section });
    await settings.turnOn('Anthropic', 'key-of-sam', (dialog) =>
      picture('What Anthropic receives', { docs: 'ai-setup', of: dialog }),
    );
    await expect(settings.section.getByText('Anthropic works.')).toBeVisible();
    await picture('Anthropic is on', { docs: 'ai-on', of: settings.section });
    requests.length = 0;
  });

  await chapter('Ask when a passport expires', async () => {
    await app.goto('/ask');
    await expect(main.getByText('Your question goes to Anthropic', { exact: false })).toBeVisible();
    await picture('Suggested questions');
    await ask('When does Rosa’s passport expire?');
    await expect(app.heading).toHaveText('When does Rosa’s passport expire?');
    await expect(main.getByText('14 May 2027')).toBeVisible(ANSWER);
    await picture('An answer with its sources', { docs: 'answer' });
    await app.axe();
    const sent = JSON.stringify(requests);
    expect(sent).toContain('Date of expiry 14 May 2027');
    expect(sent).toContain('(hidden)');
    expect(sent).not.toContain(NUMBER);
    expect(recognised).toEqual([]);
  });

  await chapter('Follow the source to its page', async () => {
    await main.getByRole('link', { name: 'Rosa passport.pdf, page 2' }).click();
    await expect(app.heading).toHaveText(/^Rosa passport/);
    await expect(page.getByRole('combobox', { name: 'Page' })).toHaveValue('2');
    await expect(main.locator('canvas').first()).toBeVisible();
    await picture('The page that the answer comes from');
    await page.goBack();
    await expect(main.getByText('14 May 2027')).toBeVisible();
  });

  await chapter('Find missing documents', async () => {
    await ask('Which of her documents are missing?');
    await expect(main.getByText('Birth certificate')).toBeVisible(ANSWER);
    await expect(main.getByText('National ID')).toBeVisible();
  });

  await chapter('Save a checklist', async () => {
    await ask('Make a checklist for that');
    await expect(main.getByText('Order a birth certificate')).toBeVisible(ANSWER);
    await main.getByRole('button', { name: 'Save to Family Resources' }).click();
    const link = main.getByRole('link', { name: 'Open the record' });
    await expect(link).toBeVisible();
    await app.axe();
    await picture('Saved checklist', { docs: 'checklist' });
    await link.click();
    await expect(app.heading).toHaveText(TITLE);
    await expect(page.getByRole('textbox', { name: 'Notes' })).toHaveValue(
      '- Order a birth certificate\n- Scan the national ID',
    );
  });

  await chapter('Come back to the chat', async () => {
    await app.goto('/ask');
    await page.getByRole('button', { name: 'Actions for this chat' }).click();
    await page.getByRole('menuitem', { name: 'Rename' }).click();
    const dialog = page.getByRole('dialog', { name: 'Rename chat' });
    await dialog.getByLabel('Name').fill('Rosa’s papers');
    await dialog.getByRole('button', { name: 'Save' }).click();
    await main.getByRole('link', { name: /Rosa’s papers/ }).click();
    await expect(app.heading).toHaveText('Rosa’s papers');
    await expect(main.getByText('14 May 2027')).toBeVisible();
  });
});

test('asks from the search window with the keyboard, and deletes the chat', async ({
  app,
  fake,
  google,
  me,
  page,
  seed,
}) => {
  await seed(me, household);
  routeAi(fake, 'api.anthropic.com', (r) =>
    anthropicAnswer(
      JSON.stringify(r.body).includes('tests the connection') ? { ok: true } : reply(r),
    ),
  );
  const main = page.getByRole('main');
  await app.open('/settings');
  await app.signIn();
  const settings = new AiSettings(page, app);
  await settings.turnOn('Anthropic', 'key-of-sam');
  await expect(settings.section.getByText('Anthropic works.')).toBeVisible();

  await app.goto('/');
  await page.keyboard.press('ControlOrMeta+k');
  await expect(page.getByRole('dialog').getByRole('combobox')).toBeFocused();
  await page.keyboard.type('When does the passport expire?');
  const option = page.getByRole('option', { name: 'Ask: When does the passport expire?' });
  await expect(option).toBeVisible();
  // The commands come last.
  await page.keyboard.press('ArrowUp');
  await expect(option).toHaveAttribute('aria-selected', 'true');
  await page.keyboard.press('Enter');
  await expect(main.getByText('14 May 2027')).toBeVisible(ANSWER);

  const box = page.getByLabel('Your question');
  await box.focus();
  await page.keyboard.type('Which are');
  await page.keyboard.press('Shift+Enter');
  await page.keyboard.type('missing?');
  await page.keyboard.press('Enter');
  await expect(main.getByText('Birth certificate')).toBeVisible(ANSWER);

  const chats = () => [...google.files.values()].filter(({ name }) => name.startsWith('chat-'));
  await expect.poll(() => chats().length).toBe(1);
  await page.getByRole('button', { name: 'Actions for this chat' }).press('Enter');
  await page.keyboard.press('End');
  await page.keyboard.press('Enter');
  await page.getByRole('dialog').getByRole('button', { name: 'Delete chat' }).press('Enter');
  await expect(app.heading).toHaveText('Ask');
  await expect(page.getByText('Chat deleted.')).toBeVisible();
  expect(chats()).toEqual([]);
});
