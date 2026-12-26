import type { FakeMail, FakeUser } from '@deedbox/fake-google';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { world } from '../../test/world.ts';
import type { World } from '../../test/world.ts';
import type { App } from '../app.ts';
import type { Gis } from '../google/gis.ts';
import { connectGmail, gmailToken } from '../google/gmailSessions.ts';
import { createVault, openVault } from '../vault/open.ts';
import type { OpenVault } from '../vault/open.ts';
import { renameFile, trashFile } from '../vault/ops/files.ts';
import { prefsOf } from '../vault/privateStore.ts';
import { importMail } from './import.ts';
import { progress } from './progress.ts';
import { accountsOf, aliasOf, changeSuffix, removeAccount, saveRules, saveRun } from './rules.ts';
import type { Rules } from './rules.ts';

const DAY = 86_400_000;
const MAILBOX = 'sam@gmail.com';
const EVERYBODY: Rules = {
  lookBack: { mode: 'years', years: 2 },
  list: { mode: 'block', senders: [] },
};
const allow = (...senders: string[]): Rules => ({
  ...EVERYBODY,
  list: { mode: 'allow', senders },
});

let w: World;
let sam: FakeUser;
/** Another account than the one that holds the household. */
let mailbox: FakeUser;
let app: App;
let v: OpenVault;
const never = new AbortController().signal;

beforeEach(async () => {
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  w = world();
  sam = w.person('sam');
  mailbox = w.google.user(MAILBOX);
  app = await w.app(sam);
  v = await openVault(app, await createVault(app, { name: 'Home' }));
  await w.clock.advance(3 * 60_000);
});
afterEach(() => vi.restoreAllMocks());

const ask =
  (chosen: FakeUser): Gis['requestToken'] =>
  async ({ scope }) => ({
    token: w.google.token(chosen, [scope], 3600),
    expiresIn: 3600,
    scopes: [scope],
  });
const connect = (on: App = app, hint?: string) => connectGmail(on, hint, ask(mailbox));

const pdf = (text: string) => new TextEncoder().encode(`%PDF-1.7\n${text}`);
function deliver(id: string, o: Partial<FakeMail> & { daysAgo?: number; text?: string } = {}) {
  const { daysAgo = 1, text = id, ...rest } = o;
  w.google.deliverMail(mailbox, {
    id,
    from: 'Water Works <bills@water.example>',
    subject: `Bill ${id}`,
    date: new Date(w.clock.now() - daysAgo * DAY).toISOString(),
    attachments: [{ filename: `${id}.pdf`, mimeType: 'application/pdf', data: pdf(text) }],
    ...rest,
  });
}
const inbox = () =>
  w
    .tree('Home/Inbox')
    .slice(1)
    .map((path) => path.replace('Home/Inbox/', ''));
const account = () => {
  const [first] = accountsOf(prefsOf(app).value.peek(), v.id);
  if (!first) throw new Error('no account');
  return first;
};
const lastRun = () => {
  const { run } = account();
  if (!run) throw new Error('nothing was imported');
  return run;
};
const outcomes = () =>
  Object.fromEntries(
    lastRun().mails.flatMap(({ files }) => files.map(({ name, outcome }) => [name, outcome])),
  );
/** Mails that were read, with repeats. */
const reads = () => w.google.requests.filter(({ url }) => /\/messages\/[^/?]+\?/.test(url)).length;
const isAdding = (r: { method: string; url: string }) =>
  r.method === 'POST' && r.url.includes('/upload/drive/v3/files');

async function start(rules: Rules = EVERYBODY): Promise<void> {
  await saveRules(app, v.id, await connect(), rules);
}

describe('the first import', () => {
  it('goes through 120 mails although it is interrupted twice', async () => {
    for (let i = 1; i <= 120; i++) deliver(`m${i}`, { daysAgo: 150 - i });
    await start();

    // The tab closes in the middle of an upload.
    const closed = new AbortController();
    const running = importMail(v, closed.signal);
    await expect.poll(() => inbox().length, { timeout: 20_000 }).toBeGreaterThan(30);
    closed.abort(new Error('closed'));
    await expect(running).rejects.toThrow('closed');
    expect(progress.value).toBeNull();
    const first = inbox().length;
    expect(first).toBeLessThan(120);
    // The oldest come first, so that what is saved says where to go on.
    expect(inbox()).toContain('m1.pdf');
    expect(inbox()).not.toContain('m120.pdf');
    await w.clock.advance(120_000);
    v.feed.stop();

    // Another device goes on, until Google ends its access to the mailbox.
    app = await w.app(sam);
    v = await openVault(app, { id: v.id, name: 'Home', driveId: null, role: 'owner' });
    await connect();
    const again = importMail(v, never);
    await expect.poll(() => inbox().length, { timeout: 20_000 }).toBeGreaterThan(first + 30);
    w.google.expireTokens(mailbox);
    await again;
    expect(lastRun().stopped).toBe('expired');
    expect(lastRun().left).toBeGreaterThan(0);
    expect(gmailToken(app, MAILBOX)).toBeNull();
    const second = inbox().length;
    expect(lastRun().left).toBe(120 - second);

    await connect(app, MAILBOX);
    await importMail(v, never);
    expect(lastRun()).toMatchObject({ stopped: null, left: 0 });
    expect(inbox().toSorted()).toEqual(
      Array.from({ length: 120 }, (_, i) => `m${i + 1}.pdf`).toSorted(),
    );
    // Only what was under way was read again, not everything.
    expect(reads()).toBeLessThan(120 + 40);

    const before = w.google.requests.length;
    await importMail(v, never);
    expect(inbox()).toHaveLength(120);
    expect(w.google.requests.slice(before).filter(isAdding)).toEqual([]);
    expect(lastRun()).toMatchObject({ stopped: null, left: 0, mails: [] });
  }, 60_000);

  it('tags what it adds with its source and its place in the mail', async () => {
    deliver('a', {
      attachments: [
        { filename: 'one.pdf', mimeType: 'application/pdf', data: pdf('1') },
        { filename: 'two.pdf', mimeType: 'application/octet-stream', data: pdf('2') },
        { filename: 'logo.png', mimeType: 'image/png', data: pdf('3') },
      ],
    });
    await start();
    await importMail(v, never);
    expect(w.file('Home/Inbox/two.pdf')).toMatchObject({
      mimeType: 'application/pdf',
      appProperties: { 'vf.src': 'gmail', 'vf.msg': 'a:2', 'vf.status': 'inbox' },
    });
    expect(inbox()).toEqual(['one.pdf', 'two.pdf']);
    const [mail] = lastRun().mails;
    expect(mail).toMatchObject({
      id: 'a',
      subject: 'Bill a',
      from: expect.stringContaining('Water'),
    });
    expect(mail?.files.map(({ fileId }) => fileId)).toEqual([
      w.file('Home/Inbox/one.pdf')?.id,
      w.file('Home/Inbox/two.pdf')?.id,
    ]);
  });
});

it('adds the same PDF once when it is in two mails', async () => {
  deliver('a', { daysAgo: 2, text: 'same' });
  deliver('b', { daysAgo: 1, text: 'same' });
  await start();
  await importMail(v, never);
  expect(inbox()).toEqual(['a.pdf']);
  expect(outcomes()).toEqual({ 'a.pdf': 'added', 'b.pdf': 'known' });
  const [b, a] = lastRun().mails;
  expect(b?.files[0]?.fileId).toBe(a?.files[0]?.fileId);
});

it('takes mail to the email-in address past an allow list, but not past a block', async () => {
  await start(allow('bank.example'));
  const alias = aliasOf(MAILBOX, account().settings);
  deliver('listed', { from: 'info@bank.example' });
  deliver('stranger');
  deliver('scan', { from: 'scanner@office.example', to: alias });
  await importMail(v, never);
  expect(inbox()).toEqual(['listed.pdf', 'scan.pdf']);

  await saveRules(app, v.id, MAILBOX, {
    ...EVERYBODY,
    list: { mode: 'block', senders: ['office.example'] },
  });
  deliver('blocked', { from: 'scanner@office.example', to: alias, daysAgo: 0 });
  await importMail(v, never);
  expect(inbox()).toEqual(['listed.pdf', 'scan.pdf', 'stranger.pdf']);
});

it('a new address ends the import of what is sent to the old one', async () => {
  await start(allow());
  const old = aliasOf(MAILBOX, account().settings);
  await changeSuffix(app, v.id, MAILBOX);
  const now = aliasOf(MAILBOX, account().settings);
  expect(now).toMatch(/^sam\+deedbox-[a-z2-9]{8}@gmail\.com$/);
  expect(now).not.toBe(old);
  deliver('old', { to: old });
  deliver('new', { to: now });
  await importMail(v, never);
  expect(inbox()).toEqual(['new.pdf']);
});

describe('what it does not bring back', () => {
  it('a file that somebody has put into the trash, also after new rules', async () => {
    deliver('a', { daysAgo: 2 });
    deliver('b');
    await start();
    await importMail(v, never);
    const file = w.file('Home/Inbox/a.pdf')?.id ?? '';
    await trashFile(v, file);
    await renameFile(v, w.file('Home/Inbox/b.pdf')?.id ?? '', 'Water bill.pdf');
    await saveRules(app, v.id, MAILBOX, allow('water.example'));
    expect(lastRun().version).not.toBe(account().settings.version);
    await importMail(v, never);
    expect(inbox()).toEqual(['Water bill.pdf']);
    expect(lastRun()).toMatchObject({ left: 0, mails: [] });
  });

  it('new rules find older mail that the last ones passed over', async () => {
    deliver('old', { daysAgo: 30, from: 'info@bank.example' });
    deliver('new');
    await start(allow('water.example'));
    await importMail(v, never);
    expect(inbox()).toEqual(['new.pdf']);
    await saveRules(app, v.id, MAILBOX, allow('water.example', 'bank.example'));
    await importMail(v, never);
    expect(inbox()).toEqual(['new.pdf', 'old.pdf']);
  });

  it('two mails of one second are told apart when only one was done', async () => {
    const date = new Date(w.clock.now() - DAY).toISOString();
    deliver('b', { date });
    await start();
    await importMail(v, never);
    // Gmail lists the newest first, and this one arrived within the same second.
    const later = new Date(Date.parse(date) + 400).toISOString();
    deliver('c', { date: later });
    const before = reads();
    await importMail(v, never);
    expect(inbox()).toEqual(['b.pdf', 'c.pdf']);
    expect(reads() - before).toBe(1);
  });
});

it('finds a mail that somebody has taken out of the spam folder later', async () => {
  deliver('rescued', { daysAgo: 25, labels: ['SPAM'] });
  deliver('older', { daysAgo: 12, from: 'info@shop.example' });
  deliver('new', { daysAgo: 1 });
  await start({ ...EVERYBODY, list: { mode: 'block', senders: ['shop.example'] } });
  await importMail(v, never);
  expect(inbox()).toEqual(['new.pdf']);
  deliver('rescued', { daysAgo: 25, labels: ['INBOX'] });
  const before = reads();
  await importMail(v, never);
  expect(inbox()).toEqual(['new.pdf', 'rescued.pdf']);
  // The others are not read again, neither now nor next time.
  await importMail(v, never);
  expect(reads() - before).toBe(1);
  expect(lastRun().seen).toHaveLength(3);
});

it('remembers only the mails that the next import finds again', async () => {
  deliver('old', { daysAgo: 90 });
  deliver('new', { daysAgo: 40 });
  await start();
  await importMail(v, never);
  expect(lastRun().seen).toEqual(['new']);
  deliver('latest', { daysAgo: 2 });
  await importMail(v, never);
  await importMail(v, never);
  expect(lastRun().seen).toEqual(['latest']);
  expect(inbox()).toEqual(['latest.pdf', 'new.pdf', 'old.pdf']);
});

it('keeps to the period of the rules', async () => {
  deliver('ancient', { daysAgo: 800 });
  deliver('old', { daysAgo: 500 });
  deliver('recent', { daysAgo: 20 });
  await start({ ...EVERYBODY, lookBack: { mode: 'new' } });
  await importMail(v, never);
  expect(inbox()).toEqual([]);
  const { since } = account().settings;
  await w.clock.advance(60_000);
  deliver('later', { daysAgo: 0 });
  // Other senders do not move the beginning of "new".
  await saveRules(app, v.id, MAILBOX, { ...allow('water.example'), lookBack: { mode: 'new' } });
  expect(account().settings.since).toBe(since);
  await importMail(v, never);
  expect(inbox()).toEqual(['later.pdf']);

  const range = { mode: 'range' as const, from: '2025-07-01', to: '2025-12-31' };
  await saveRules(app, v.id, MAILBOX, { ...EVERYBODY, lookBack: range });
  await importMail(v, never);
  expect(inbox()).toEqual(['later.pdf', 'old.pdf']);
  await saveRules(app, v.id, MAILBOX, EVERYBODY);
  await importMail(v, never);
  expect(inbox()).toEqual(['later.pdf', 'old.pdf', 'recent.pdf']);
});

it('says what it could not use, and goes on', async () => {
  const fake = { filename: 'fake.pdf', mimeType: 'application/pdf' };
  deliver('gone', { daysAgo: 9 });
  deliver('broken', { daysAgo: 8 });
  deliver('fake', {
    daysAgo: 7,
    attachments: [{ ...fake, data: new TextEncoder().encode('<html>') }],
  });
  deliver('draft', { daysAgo: 6, labels: ['DRAFT'] });
  deliver('good', { daysAgo: 5 });
  await start();
  const refuse = (part: string) =>
    w.google.fail((r) => r.url.includes(part), new Response('{}', { status: 404 }));
  refuse('/messages/gone?');
  refuse('/messages/broken/attachments/');
  await importMail(v, never);
  expect(outcomes()).toEqual({
    'broken.pdf': 'unreadable',
    'fake.pdf': 'not-pdf',
    'good.pdf': 'added',
  });
  expect(lastRun()).toMatchObject({ stopped: null, left: 0 });
});

describe('limits and failures', () => {
  const limited = (status: number, reason: string) =>
    new Response(JSON.stringify({ error: { errors: [{ reason }] } }), { status });
  const isGmail = (r: Request) => r.url.includes('gmail.googleapis.com');
  const isMessage = (r: Request) => isGmail(r) && /messages\/m/.test(r.url);

  it('waits when Gmail asks it to slow down', async () => {
    for (let i = 1; i <= 8; i++) deliver(`m${i}`, { daysAgo: 20 - i });
    await start();
    w.google.fail(isMessage, limited(429, 'rateLimitExceeded'), 3);
    w.google.fail(isMessage, limited(403, 'userRateLimitExceeded'), 3);
    const running = importMail(v, never);
    await w.clock.advance(120_000);
    await running;
    expect(inbox()).toHaveLength(8);
    expect(lastRun().stopped).toBeNull();
  });

  it('stops when it goes on, and later carries on from there', async () => {
    for (let i = 1; i <= 8; i++) deliver(`m${i}`, { daysAgo: 20 - i });
    await start();
    w.google.fail(
      (r) => isMessage(r) && r.url.includes('m5'),
      limited(429, 'rateLimitExceeded'),
      6,
    );
    const running = importMail(v, never);
    await w.clock.advance(300_000);
    await running;
    expect(lastRun()).toMatchObject({ stopped: 'busy', left: 4 });
    expect(inbox()).toEqual(['m1.pdf', 'm2.pdf', 'm3.pdf', 'm4.pdf']);
    await importMail(v, never);
    expect(lastRun()).toMatchObject({ stopped: null, left: 0 });
    expect(inbox()).toHaveLength(8);
  });

  it.each([
    ['full', isAdding, limited(403, 'storageQuotaExceeded')],
    ['offline', isGmail, 'network' as const],
    ['refused', isGmail, limited(403, 'accessNotConfigured')],
    ['failed', isGmail, limited(400, 'badRequest')],
  ])('stops as %s', async (stopped, isIt, answer) => {
    deliver('m1');
    await start();
    const { settings } = account();
    w.google.fail(isIt, answer);
    await importMail(v, never);
    expect(lastRun().stopped).toBe(stopped);
    expect(lastRun().version).toBe(settings.version);
    await importMail(v, never);
    expect(inbox()).toEqual(['m1.pdf']);
  });
});

it('never opens the window by itself, and leaves other accounts alone', async () => {
  deliver('a');
  await saveRules(app, v.id, MAILBOX, EVERYBODY);
  const before = w.google.requests.length;
  await importMail(v, never);
  expect(w.google.requests.slice(before).some(({ url }) => url.includes('gmail'))).toBe(false);
  expect(account().run).toBeNull();
  await connect();
  await importMail(v, never, 'other@gmail.com');
  expect(inbox()).toEqual([]);
});

it('two tabs do not add the same mail twice', async () => {
  for (let i = 1; i <= 5; i++) deliver(`m${i}`);
  await start();
  await Promise.all([importMail(v, never), importMail(v, never)]);
  expect(inbox()).toHaveLength(5);
});

describe('during an import', () => {
  const many = () => {
    for (let i = 1; i <= 60; i++) deliver(`m${i}`, { daysAgo: 100 - i });
  };
  const runs = () =>
    Object.values(prefsOf(app).value.peek()?.gmailRuns ?? {}).flatMap(({ v: run }) => run ?? []);

  it('removing the account ends it', async () => {
    many();
    await start();
    const running = importMail(v, never);
    await expect.poll(() => inbox().length, { timeout: 20_000 }).toBeGreaterThan(9);
    await removeAccount(app, v.id, MAILBOX);
    const there = inbox().length;
    await running;
    // One was on its way already.
    expect(inbox().length).toBeLessThanOrEqual(there + 1);
    expect(progress.value).toBeNull();
    expect(gmailToken(app, MAILBOX)).toBeNull();
    expect(accountsOf(prefsOf(app).value.peek(), v.id)).toEqual([]);
    expect(runs()).toEqual([]);
  });

  it('other rules end it, and what follows keeps to them', async () => {
    many();
    deliver('blocked', { from: 'info@shop.example', daysAgo: 1 });
    await start();
    const running = importMail(v, never);
    // Until it has saved how far it is, which comes a moment after the tenth mail is filed.
    await expect.poll(() => account().run, { timeout: 20_000 }).toBeTruthy();
    const list = { mode: 'block' as const, senders: ['shop.example'] };
    await saveRules(app, v.id, MAILBOX, { ...EVERYBODY, list });
    await running;
    expect(inbox().length).toBeLessThan(60);
    expect(lastRun().version).not.toBe(account().settings.version);
    await importMail(v, never);
    expect(inbox()).toHaveLength(60);
    expect(inbox()).not.toContain('blocked.pdf');
    expect(lastRun()).toMatchObject({ stopped: null, left: 0 });
  });

  it('a mailbox stays open while another household imports from it', async () => {
    await start();
    await saveRules(app, 'other', MAILBOX, EVERYBODY);
    await removeAccount(app, v.id, MAILBOX);
    expect(gmailToken(app, MAILBOX)).not.toBeNull();
  });

  it('a result that comes too late is not kept', async () => {
    deliver('a');
    await start();
    await importMail(v, never);
    const late = lastRun();
    await saveRules(app, v.id, MAILBOX, allow());
    await saveRun(app, v.id, MAILBOX, { ...late, at: 'late' });
    expect(lastRun().at).toBe(late.at);
    await removeAccount(app, v.id, MAILBOX);
    await saveRun(app, v.id, MAILBOX, late);
    expect(runs()).toEqual([]);
  });
});

it('a sign-out ends the import and forgets the mailbox', async () => {
  for (let i = 1; i <= 20; i++) deliver(`m${i}`);
  await start();
  const letGo = w.google.hold((r) => isAdding(r) && inbox().length >= 2);
  const running = importMail(v, never);
  // It ends while the sign-out is still being waited for.
  running.catch(() => {});
  await expect.poll(() => inbox().length).toBeGreaterThan(1);
  await app.auth.signOut();
  await expect(running).rejects.toThrow('signed-out');
  letGo();
  const there = inbox().length;
  await app.auth.signIn(sam.email);
  expect(gmailToken(app, MAILBOX)).toBeNull();
  await w.clock.advance(60_000);
  expect(inbox()).toHaveLength(there);
});
