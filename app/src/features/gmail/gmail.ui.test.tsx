import { signal } from '@preact/signals';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { page, userEvent } from 'vitest/browser';
import { expectAccessible, mount } from '../../../test/ui.tsx';
import { AppContext } from '../../app.ts';
import type { App } from '../../app.ts';
import { SignInError } from '../../core/errors.ts';
import { progress } from '../../gmail/progress.ts';
import { closeDialogs, DialogHost } from '../../shell/dialogs.tsx';
import { ToastHost } from '../../shell/toasts.tsx';
import type { Editor } from '../../sync/docs.ts';
import type { GmailRun, GmailSettings, PrefsDoc } from '../../vault/formats.ts';
import type { OpenVault } from '../../vault/open.ts';
import HomeCard from './HomeCard.tsx';
import { dueAccounts, isDue, putAway } from './offered.ts';
import SettingsPanel from './SettingsPanel.tsx';

const EMAIL = 'sam@gmail.com';
const mocks = vi.hoisted(() => ({
  connect: vi.fn<(app: unknown, email?: string) => Promise<string>>(),
  importMail: vi.fn(async () => {}),
}));
const { mailboxes } = vi.hoisted(() => ({
  mailboxes: { current: null as unknown as { value: readonly string[] } },
}));
vi.mock('../../google/gmailSessions.ts', () => {
  mailboxes.current = signal<readonly string[]>([]);
  return {
    connectGmail: mocks.connect,
    endGmailSession: () => (mailboxes.current.value = []),
    gmailToken: (_: unknown, email: string) =>
      mailboxes.current.value.includes(email) ? 'token' : null,
  };
});
vi.mock('../../gmail/import.ts', () => ({ importMail: mocks.importMail }));

beforeEach(() => {
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  mocks.connect.mockImplementation(async (_, email = EMAIL) => {
    // A popup only opens while the click is still being handled.
    if (!navigator.userActivation.isActive) throw new Error('blocked');
    mailboxes.current.value = [email];
    return email;
  });
});
afterEach(() => {
  closeDialogs();
  mailboxes.current.value = [];
  progress.value = null;
  putAway.value = [];
  vi.restoreAllMocks();
  mocks.connect.mockReset();
  mocks.importMail.mockClear();
});

const SETTINGS: GmailSettings = {
  lookBack: { mode: 'years', years: 1 },
  list: { mode: 'allow', senders: ['water.example'] },
  suffix: 'deedbox-k7m2q9ab',
  since: '2028-01-05T10:00:00Z',
  version: 'one',
};
const RUN: GmailRun = {
  version: 'one',
  seenTo: null,
  seen: [],
  at: '2028-02-01T10:00:00Z',
  left: 0,
  stopped: null,
  mails: [
    {
      id: 'm1',
      from: 'Water Works <bills@water.example>',
      subject: 'Your bill',
      at: '2028-01-31T10:00:00Z',
      files: [
        { name: 'bill.pdf', outcome: 'added', fileId: 'f1' },
        { name: 'terms.pdf', outcome: 'known', fileId: 'gone' },
        { name: 'broken.pdf', outcome: 'not-pdf' },
      ],
    },
  ],
};

/** A household whose preferences are in memory. */
function household(settings?: GmailSettings, run?: GmailRun) {
  const reg = <T,>(v: T) => ({ v, t: '', by: '' });
  const key = `v1/${EMAIL}`;
  const doc = signal<Partial<PrefsDoc>>({
    ...(settings && { gmail: { [key]: reg(settings) } }),
    ...(run && { gmailRuns: { [key]: reg(run) } }),
  });
  const change = (path: string[], value: unknown) => {
    const [map = '', name = ''] = path;
    const before = (doc.peek() as Record<string, object>)[map];
    doc.value = { ...doc.peek(), [map]: { ...before, [name]: reg(value) } };
  };
  const editor = { set: change, del: (path: string[]) => change(path, null) } as unknown as Editor;
  const state = signal({ status: 'active' });
  const app = {
    auth: { session: () => new AbortController().signal, state },
    clock: { now: () => Date.parse('2028-02-01T12:00:00Z') },
    http: { serverOffset: () => 0 },
    private: {
      doc: () => ({
        value: doc,
        load: async () => doc.peek(),
        edit: async (work: (e: Editor, now: unknown) => void) => work(editor, doc.peek()),
      }),
    },
    vault: signal<OpenVault | null>(null),
  } as unknown as App;
  const vault = {
    app,
    id: 'v1',
    role: 'owner',
    editable: signal(true),
    model: { files: signal(new Map([['f1', {}]])) },
  } as unknown as OpenVault;
  (app.vault as { value: OpenVault | null }).value = vault;
  const finish = (next: GmailRun) => change(['gmailRuns', key], next);
  return { app, state, vault, finish, settings: () => doc.value.gmail?.[key]?.v };
}

const show = (app: App, content: preact.ComponentChild) =>
  mount(
    <AppContext.Provider value={app}>
      {content}
      <DialogHost />
      <ToastHost />
    </AppContext.Provider>,
  );
const button = (name: string) => page.getByRole('button', { name, exact: true });
const senders = () => page.getByRole('textbox', { name: 'Senders' });

it('says what is read, connects from the click and imports with the rules', async () => {
  const { app, settings, vault } = household();
  show(app, <SettingsPanel vault={vault} />);
  await expect.element(page.getByText(/cannot send, change or delete anything/)).toBeVisible();
  await expect.element(page.getByText(/sender, subject and date/)).toBeVisible();
  await expectAccessible();
  await userEvent.click(button('Connect a Gmail account'));
  await expect.element(page.getByRole('dialog', { name: `Import from ${EMAIL}` })).toBeVisible();
  await expectAccessible();
  // Nothing is kept until the rules are saved.
  expect(settings()).toBeUndefined();

  await userEvent.fill(senders(), 'water.example\nx} from:evil.example');
  await userEvent.click(button('Save and import'));
  await expect.element(page.getByText(/neither an address nor a domain: x} from:/)).toBeVisible();
  await expect.element(senders()).toHaveFocus();
  await userEvent.fill(senders(), ' Bills@Water.Example \n\nbank.example, bank.example');
  await userEvent.click(page.getByRole('radio', { name: /^Between two dates/ }));
  await userEvent.click(button('Save and import'));
  await expect.element(page.getByText('Choose a day.').first()).toBeVisible();
  await userEvent.fill(page.getByLabelText('From'), '2027-05-01');
  await userEvent.fill(page.getByLabelText('To', { exact: true }), '2027-04-01');
  await expect.element(page.getByText(/not before the first one/)).toBeVisible();
  await userEvent.fill(page.getByLabelText('To', { exact: true }), '2027-05-31');
  await userEvent.click(button('Save and import'));

  await expect.element(page.getByRole('heading', { name: EMAIL })).toBeVisible();
  expect(settings()).toMatchObject({
    lookBack: { mode: 'range', from: '2027-05-01', to: '2027-05-31' },
    list: { mode: 'allow', senders: ['bills@water.example', 'bank.example'] },
  });
  expect(mocks.importMail).toHaveBeenCalledWith(vault, expect.any(AbortSignal), EMAIL);
});

it('keeps nothing when the rules are cancelled, and says why connecting failed', async () => {
  const { app, settings, vault } = household();
  show(app, <SettingsPanel vault={vault} />);
  await userEvent.click(button('Connect a Gmail account'));
  await userEvent.click(button('Cancel'));
  expect(settings()).toBeUndefined();
  expect(mocks.importMail).not.toHaveBeenCalled();

  mocks.connect.mockRejectedValueOnce(new SignInError('scope-missing'));
  await userEvent.click(button('Connect a Gmail account'));
  await expect
    .element(page.getByRole('alert').and(page.getByText(/allow it to read your mail/)))
    .toBeVisible();
});

it('shows how the last import went and what came of each mail', async () => {
  const { app, vault } = household(SETTINGS, RUN);
  show(app, <SettingsPanel vault={vault} />);
  const status = page.getByRole('region', { name: EMAIL }).getByRole('status');
  await expect.element(status).toHaveTextContent('Last import: 2 hours ago. 1 document was added.');
  await expect
    .element(page.getByText('Mail from 1 sender on your list, of the last year.'))
    .toBeVisible();
  await userEvent.click(page.getByText('What it found'));
  await expect.element(page.getByRole('link', { name: 'bill.pdf' })).toBeVisible();
  // It is no longer there.
  expect(page.getByRole('link', { name: 'terms.pdf' }).query()).toBeNull();
  await expect.element(page.getByText('Not a real PDF')).toBeVisible();
  await expectAccessible();

  progress.value = { vaultId: 'v1', email: EMAIL, done: 3, total: 9 };
  await expect.element(page.getByRole('progressbar')).toHaveAttribute('value', '3');
  progress.value = { vaultId: 'other', email: EMAIL, done: 3, total: 9 };
  await expect.element(status).toHaveTextContent('Last import: 2 hours ago. 1 document was added.');
});

it.each([
  [{ stopped: 'expired' as const, left: 4 }, /ended the access.*4 mails are left/],
  [{ stopped: 'full' as const }, /Drive is full/],
  [{ stopped: 'refused' as const }, /turn on the Gmail API/],
  [{ left: 1 }, /ended before it was done. 1 mail is left/],
  [{ version: 'older' }, /Nothing has been imported with these rules/],
])('explains %j', async (change, text) => {
  const { app, vault } = household(SETTINGS, { ...RUN, ...change });
  show(app, <SettingsPanel vault={vault} />);
  await expect.element(page.getByRole('status').and(page.getByText(text))).toBeVisible();
});

it('opens the mailbox again from a click, and keeps the focus on the button', async () => {
  const { app, state, vault } = household(SETTINGS, { ...RUN, stopped: 'expired' });
  show(app, <SettingsPanel vault={vault} />);
  // The PDFs could not be stored now, and the shell asks to reconnect first.
  state.value = { status: 'expired' };
  await expect.element(button('Reconnect and import')).toBeDisabled();
  state.value = { status: 'active' };
  await userEvent.click(button('Reconnect and import'));
  expect(mocks.connect).toHaveBeenCalledWith(app, EMAIL);
  await expect.element(button('Import now')).toHaveFocus();
  expect(mocks.importMail).toHaveBeenCalledTimes(1);
  await userEvent.click(button('Import now'));
  expect(mocks.connect).toHaveBeenCalledTimes(1);
  expect(mocks.importMail).toHaveBeenCalledTimes(2);
});

it('gives the email-in address away in every form, and changes it after a question', async () => {
  const { app, settings, vault } = household(SETTINGS, RUN);
  show(app, <SettingsPanel vault={vault} />);
  const alias = `sam+${SETTINGS.suffix}@gmail.com`;
  await expect.element(page.getByText(alias)).toBeVisible();
  const write = vi.spyOn(navigator.clipboard, 'writeText').mockResolvedValue();
  await userEvent.click(button('Copy'));
  expect(write).toHaveBeenCalledWith(alias);

  let card: Blob | undefined;
  vi.spyOn(URL, 'createObjectURL').mockImplementation((blob) => {
    card = blob as Blob;
    return 'blob:x';
  });
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
  await userEvent.click(button('Save as contact'));
  await expect
    .poll(() => card?.text())
    .toMatch(/FN:Deedbox[^]*EMAIL.*sam\+deedbox-k7m2q9ab@gmail\.com/);

  const test = page.getByRole('link', { name: 'Send a test' });
  const url = new URL(test.element().getAttribute('href') ?? '');
  expect(decodeURIComponent(url.pathname)).toBe(alias);
  expect(url.search).not.toContain('+');

  await userEvent.click(button('Change address…'));
  await userEvent.click(button('Change address'));
  await expect.element(page.getByText(alias)).not.toBeInTheDocument();
  expect(settings()).toMatchObject({ ...SETTINGS, suffix: expect.stringMatching(/^deedbox-/) });
  await expect.element(button('Change address…')).toHaveFocus();
});

it('removes an account, and the focus goes to the button for another', async () => {
  const { app, settings, vault } = household(SETTINGS, RUN);
  show(app, <SettingsPanel vault={vault} />);
  await userEvent.click(button('Remove…'));
  await expect.element(page.getByText(/stay in your household/)).toBeVisible();
  await expectAccessible();
  await userEvent.click(button('Remove account'));
  await expect.element(button('Connect a Gmail account')).toHaveFocus();
  expect(settings()).toBeNull();
});

it('the card on Home imports with a click or goes away', async () => {
  const { app, vault } = household(SETTINGS);
  show(app, <HomeCard vault={vault} />);
  await expectAccessible();
  await userEvent.click(button(`Import from ${EMAIL}`));
  expect(mocks.connect).toHaveBeenCalledWith(app, EMAIL);
  expect(mocks.importMail).toHaveBeenCalledTimes(1);
  await userEvent.click(button('Not now'));
  expect(putAway.value).toEqual(['v1']);
});

/** As the screen shows it, only while it is due. */
const Card = ({ vault }: { vault: OpenVault }) =>
  isDue(vault) ? <HomeCard vault={vault} /> : <p>No card</p>;

it.each<[string, Partial<GmailRun>, RegExp, string[]]>([
  ['that nothing came', { mails: [] }, /: There were no new documents\.$/, []],
  ['what came', {}, /: 1 document was added\.$/, ['Go to the Inbox']],
  [
    'why it stopped',
    { stopped: 'offline', left: 3, mails: [] },
    /: The connection was lost during the last import\. 3 mails are left\.$/,
    ['Settings'],
  ],
])('the card stays while it imports, and Home then says %s', async (_, change, result, next) => {
  const { app, finish, vault } = household(SETTINGS);
  let end = () => {};
  mocks.importMail.mockImplementationOnce(() => new Promise((resolve) => (end = resolve)));
  show(app, <Card vault={vault} />);
  const pressed = button(`Import from ${EMAIL}`);
  await userEvent.click(pressed);
  progress.value = { vaultId: 'v1', email: EMAIL, done: 0, total: null };
  await expect.element(page.getByText(`Looking for mail in ${EMAIL}`)).toBeVisible();
  await expect.element(pressed).toHaveFocus();
  progress.value = { vaultId: 'v1', email: EMAIL, done: 3, total: 9 };
  await expect.element(page.getByRole('progressbar')).toHaveAttribute('value', '3');
  await expect.element(button('Not now')).not.toBeInTheDocument();
  await expectAccessible();

  finish({ ...RUN, ...change });
  progress.value = null;
  end();
  await expect.element(page.getByText('No card')).toBeVisible();
  const told = page.getByText(result);
  await expect.element(told).toBeVisible();
  const leads = page
    .elementLocator(told.element().parentElement!)
    .getByRole('button', { name: /^(Go to the Inbox|Settings)$/ });
  expect(leads.elements().map((one) => one.textContent)).toEqual(next);
});

it('says nothing more on Home about days that are past and imported', () => {
  const lookBack = { mode: 'range', from: '2027-01-01', to: '2027-12-31' } as const;
  const due = (run: Partial<GmailRun>, to: string = lookBack.to) => {
    const settings = { ...SETTINGS, lookBack: { ...lookBack, to } };
    return dueAccounts(household(settings, { ...RUN, ...run }).vault).length;
  };
  const longAgo = '2028-01-20T10:00:00Z';
  expect(due({ at: longAgo })).toBe(0);
  expect(due({ at: longAgo, left: 2 })).toBe(1);
  expect(due({ at: longAgo, stopped: 'offline' })).toBe(1);
  expect(due({ at: longAgo, version: 'older' })).toBe(1);
  // Mail of these days could still come after that import.
  expect(due({ at: '2027-12-30T10:00:00Z' })).toBe(1);
  expect(due({ at: longAgo }, '2028-06-30')).toBe(1);
});
