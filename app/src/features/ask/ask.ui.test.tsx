import { signal } from '@preact/signals';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { page, userEvent } from 'vitest/browser';
import { addFile, memoryVault } from '../../../test/memoryVault.ts';
import { expectAccessible, mount } from '../../../test/ui.tsx';
import * as active from '../../ai/active.ts';
import { fakeProvider } from '../../ai/testing/fakeProvider.ts';
import type { Reply } from '../../ai/testing/fakeProvider.ts';
import { activeProvider, AiError } from '../../ai/types.ts';
import type { AiErrorKind } from '../../ai/types.ts';
import { AppContext } from '../../app.ts';
import type { App } from '../../app.ts';
import { chatsOf } from '../../ask/chat.ts';
import { answer as says, call, step } from '../../ask/testing.ts';
import { closeDialogs, DialogHost } from '../../shell/dialogs.tsx';
import { navigate, route, startRouter } from '../../shell/router.ts';
import { ToastHost } from '../../shell/toasts.tsx';
import { memoryCache, memoryDrive, testDevice } from '../../sync/testing.ts';
import type { OpenVault } from '../../vault/open.ts';
import * as files from '../../vault/ops/files.ts';
import { createPage } from '../../vault/ops/pages.ts';
import { createPrivateStore } from '../../vault/privateStore.ts';
import { writeTags } from '../../vault/tags.ts';
import ChatScreen from './ChatScreen.tsx';
import feature from './feature.ts';
import NewChat from './NewChat.tsx';
import { stopAll } from './sessions.ts';

vi.mock('../../vault/ops/files.ts', () => ({ uploadTo: vi.fn(), findDuplicate: vi.fn() }));
vi.mock('../../ai/active.ts', async (original) => ({
  ...(await original<typeof active>()),
  loadChoice: vi.fn(async () => {}),
  choiceOf: vi.fn(() => null),
  turnOnHere: vi.fn(),
}));

let v: OpenVault;
let stopRouter = () => {};
beforeEach(async () => {
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  history.replaceState(null, '', '#/ask');
  stopRouter = startRouter(feature.routes ?? []);
  const vault = await memoryVault();
  const drive = memoryDrive();
  const cache = memoryCache();
  Object.assign(cache, { pin: () => cache, wipe: async () => {} });
  const device = testDevice({
    cache,
    drive: { ...drive.client(), delete: async (id: string) => drive.remove(id) },
  });
  Object.assign(vault.app, { private: createPrivateStore(device), vault: signal(vault) });
  v = vault;
  await createPage(v, {
    id: 'anna',
    type: 'family.person',
    title: 'Anna Keller',
    fields: { passportExpires: '2027-05-14' },
  });
  vi.mocked(files.findDuplicate).mockResolvedValue(null);
  vi.mocked(files.uploadTo).mockImplementation(async (at, _dest, file) => {
    const appProperties = writeTags({ kind: 'file', vault: at.id, status: 'inbox' });
    const about = { name: file.name, mimeType: file.type, parents: [at.id], appProperties };
    const item = await at.app.drive.createText(about, await file.text());
    await at.feed.ingest([item]);
    return item.id;
  });
});
afterEach(() => {
  // What is said at the end of one test would lie over the buttons of the next.
  for (const close of document.querySelectorAll<HTMLElement>('[aria-label="Dismiss"]'))
    close.click();
  stopAll();
  stopRouter();
  closeDialogs();
  activeProvider.value = null;
  vi.mocked(active.choiceOf).mockReturnValue(null);
  vi.mocked(active.loadChoice).mockResolvedValue();
  vi.restoreAllMocks();
});

function Screens() {
  const { params, path } = route.value;
  return params.chatId ? <ChatScreen key={path} params={params} /> : <NewChat />;
}
function show(replies: Reply[] | null = null, app: App = v.app) {
  if (replies) activeProvider.value = fakeProvider(replies);
  mount(
    <AppContext.Provider value={app}>
      <Screens />
      <DialogHost />
      <ToastHost />
    </AppContext.Provider>,
  );
}
const button = (name: string | RegExp) => page.getByRole('button', { name, exact: true });
const box = () => page.getByLabelText('Your question');
const heading = () => page.getByRole('heading', { level: 1 });
const put = async (text: string) => {
  await userEvent.fill(box(), text);
  await userEvent.keyboard('{Enter}');
};

it('shows the numbers and bullets of a list in an answer', async () => {
  show([says('Do this:\n\n1. Call\n2. Sign\n\n- Pen\n- Paper')]);
  await put('What now?');
  await expect.element(page.getByText('Sign')).toBeVisible();
  const styleOf = (text: string) => {
    const item = page.getByRole('listitem').filter({ hasText: new RegExp(`^${text}$`) });
    return getComputedStyle(item.element()).listStyleType;
  };
  expect([styleOf('Call'), styleOf('Pen')]).toEqual(['decimal', 'disc']);
});

describe('without a model', () => {
  it('explains the three ways to get one', async () => {
    show();
    const card = page.getByRole('region', { name: 'Choose what answers your questions' });
    await expect.element(card).toBeVisible();
    expect(card.getByRole('listitem').elements()).toHaveLength(3);
    await expect
      .element(card.getByRole('link', { name: 'Choose in Settings' }))
      .toHaveAttribute('href', '#/settings');
    await expect.element(box()).not.toBeInTheDocument();
    await expectAccessible();
  });

  it('offers to turn on here what the person uses elsewhere', async () => {
    const [def] = active.providers;
    if (!def) throw new Error('no provider');
    vi.mocked(active.choiceOf).mockReturnValue({ def, model: 'm', key: 'k' });
    show();
    await userEvent.click(button(`Turn on ${def.label} on this device`));
    expect(active.turnOnHere).toHaveBeenCalledWith(def.id);
    await expectAccessible();
  });

  it('says that the choice could not be looked up', async () => {
    vi.mocked(active.loadChoice).mockRejectedValueOnce(new Error('no'));
    show();
    await expect.element(page.getByText(/could not look up which model/)).toBeVisible();
    await userEvent.click(button('Try again'));
    await expect.element(page.getByText('Your own key at a service')).toBeVisible();
  });
});

it('asks, shows each step, and links the sources', async () => {
  let go = () => {};
  const waiting = new Promise<void>((resolve) => (go = resolve));
  show([
    step(call('search', 'passport'), call('get_page', 'anna'), call('list_gaps')),
    async () => {
      await waiting;
      return says('It expires in **May**. [Look](https://evil.example/?q=1)', {
        citations: [{ id: 'anna', page: 0 }],
      });
    },
  ]);
  await expect.element(page.getByText(/goes to Anthropic/)).toBeVisible();
  await expect.element(button('Ask')).toBeDisabled();
  await expectAccessible();
  await put('When does the passport expire?');
  await expect.element(heading()).toHaveTextContent('When does the passport expire?');
  await expect.element(page.getByText('Searching for “passport”')).toBeVisible();
  await expect.element(page.getByText('Opening Anna Keller')).toBeVisible();
  await expect.element(page.getByText('Checking which documents are missing')).toBeVisible();
  await expect.element(button('Stop')).toBeVisible();
  await expectAccessible();
  go();
  await expect.element(page.getByText(/It expires in/)).toBeVisible();
  await expect
    .element(page.getByRole('log').getByRole('link', { name: /Anna Keller/ }))
    .toHaveAttribute('href', '#/p/anna');
  await expect.element(page.getByRole('link', { name: 'Look' })).not.toBeInTheDocument();
  await expect.element(button('Ask')).toBeVisible();
  await expectAccessible();
});

it('stops, and can try again', async () => {
  show([
    ({ signal: stopped }) =>
      new Promise((_, no) => {
        stopped.addEventListener('abort', () => no(stopped.reason as Error));
      }),
  ]);
  await put('When?');
  await userEvent.click(button('Stop'));
  await expect.element(page.getByText('This question has no answer yet.')).toBeVisible();
  activeProvider.value = fakeProvider([says('Now.')]);
  await userEvent.click(button('Try again'));
  await expect.element(page.getByText('Now.')).toBeVisible();
});

it.each<[AiErrorKind, RegExp]>([
  ['key', /did not accept your key/],
  ['browser-blocked', /requests from a browser/],
  ['refused', /refused to answer/],
  ['too-long', /more than the model can take/],
  ['rate', /busy/],
  ['offline', /could not be reached/],
  ['bad-output', /did not give an answer/],
])('says why there is no answer: %s', async (kind, words) => {
  show([new AiError(kind)]);
  await put('When?');
  await expect.element(page.getByRole('alert')).toMatchTextContent(words);
  await expect.element(button('Try again')).toBeVisible();
});

it('saves a checklist and leads to the record', async () => {
  const checklists = [{ title: 'Leaving home', items: ['Water', 'Keys'] }];
  show([says('', { checklists })]);
  await put('Make a checklist');
  await userEvent.click(button('Save to Family Resources'));
  const link = page.getByRole('link', { name: 'Open the record' });
  await expect.element(link).toBeVisible();
  await expectAccessible();
  const made = [...v.model.pages.value.values()].find(({ title }) => title === 'Leaving home');
  expect(made?.doc.notes.v).toBe('- Water\n- Keys');
  await expect.element(link).toHaveAttribute('href', `#/p/${made?.id}`);
  await expect.element(button('Save to Family Resources')).not.toBeInTheDocument();
});

it('puts a file in the Inbox and proposes to file it from there', async () => {
  show([
    ({ messages }) => {
      const id = /file (\S+) \| Bill\.pdf/.exec(messages.at(-1)?.content ?? '')?.[1] ?? '';
      return says('A bill for water.', { toFile: [id], citations: [{ id, page: 0 }] });
    },
  ]);
  const input = page.getByLabelText('Add a file');
  await userEvent.upload(input, new File(['x'], 'tool.exe'));
  await expect.element(page.getByText('Deedbox does not take files like tool.exe.')).toBeVisible();
  await userEvent.upload(input, new File(['1'], 'Bill.pdf', { type: 'application/pdf' }));
  await expect.element(button('Leave out Bill.pdf')).toBeVisible();
  await put('File this');
  const link = page.getByRole('link', { name: 'Review and file Bill.pdf' });
  await expect.element(link).toBeVisible();
  const id = [...v.model.files.value.keys()][0];
  await expect.element(link).toHaveAttribute('href', `#/inbox/${id}`);
  // The icon marks it already.
  await expect
    .element(page.getByRole('listitem').filter({ has: link }).last())
    .toHaveStyle({ listStyleType: 'none' });
  await expectAccessible();
});

it('says when a file could not be uploaded, and asks without it', async () => {
  vi.mocked(files.uploadTo).mockRejectedValue(new Error('no'));
  show([says('Fine.')]);
  const input = page.getByLabelText('Add a file');
  await userEvent.upload(input, new File(['1'], 'Bill.pdf', { type: 'application/pdf' }));
  await expect.element(page.getByText('Bill.pdf could not be uploaded.')).toBeVisible();
  await expect.element(button('Leave out Bill.pdf')).not.toBeInTheDocument();
  await put('When?');
  await expect.element(page.getByText('Fine.')).toBeVisible();
});

it('renames and deletes a chat from the list', async () => {
  show([says('Now.')]);
  await put('When?');
  await expect.element(page.getByText('Now.')).toBeVisible();
  navigate('/ask');
  await expect.element(page.getByRole('link', { name: /When\?/ })).toBeVisible();
  const choose = async (item: string) => {
    await userEvent.click(button('Actions for this chat'));
    await userEvent.click(page.getByRole('menuitem', { name: item }));
  };
  await choose('Rename');
  const dialog = page.getByRole('dialog');
  await userEvent.clear(dialog.getByLabelText('Name'));
  await userEvent.click(dialog.getByRole('button', { name: 'Save' }));
  await expect.element(dialog.getByText('Enter a name.')).toBeVisible();
  await userEvent.fill(dialog.getByLabelText('Name'), 'Passport');
  await userEvent.click(dialog.getByRole('button', { name: 'Save' }));
  await expect.element(page.getByRole('link', { name: /Passport/ })).toBeVisible();
  await expectAccessible();
  await choose('Delete');
  await userEvent.click(page.getByRole('dialog').getByRole('button', { name: 'Delete chat' }));
  await expect.element(page.getByText('Chat deleted.')).toBeVisible();
  expect(chatsOf(v.app, v.id)).toEqual([]);
});

it('cites pages of files, and says when a source has gone', async () => {
  const id = await addFile(v, 'anna', 'Letter.txt');
  show([
    step(call('search', 'letter')),
    says('See the letter.', {
      citations: [
        { id, page: 1 },
        { id: 'anna', page: 0 },
      ],
    }),
  ]);
  await put('What?');
  await expect
    .element(page.getByRole('link', { name: 'Letter.txt' }))
    .toHaveAttribute('href', `#/f/${id}`);
  await v.app.drive.update(id, { trashed: true });
  const item = await v.app.drive.get(id);
  await v.feed.ingest([item]);
  await expect.element(page.getByText(/not there any more/)).toBeVisible();
});

it('asks what was typed into the search window', async () => {
  const command = feature.commands?.[0];
  expect(command?.title(' When does it end? ')).toBe('Ask: When does it end?');
  show([says('Soon.')]);
  navigate('/search');
  await command?.run('When does it end?');
  await expect.element(page.getByText('Soon.')).toBeVisible();
  expect(chatsOf(v.app, v.id)).toHaveLength(1);
});

it('asks a suggested question', async () => {
  show([says('A passport.')]);
  await userEvent.click(button('What is coming up for Anna Keller?'));
  await expect.element(page.getByText('A passport.')).toBeVisible();
});

it('says that a chat is not here', async () => {
  navigate('/ask/unknown');
  show([says('x')]);
  await expect.element(page.getByText(/This chat is not here/)).toBeVisible();
  await expectAccessible();
});

it('offers no uploads to somebody with a part of the household', async () => {
  const partial = { ...v, role: 'partial' as const };
  show([says('x')], { ...v.app, vault: signal(partial) });
  await expect.element(box()).toBeVisible();
  await expect.element(page.getByLabelText('Add a file')).not.toBeInTheDocument();
});
