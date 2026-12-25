import type { Bytes } from '../core/crypto.ts';
import { b64url } from '../core/crypto.ts';
import { createGmail } from '../google/gmail.ts';
import type { Gmail, GmailMessage, GmailPart } from '../google/gmail.ts';
import { endGmailSession, gmailToken } from '../google/gmailSessions.ts';
import { GoogleError } from '../google/http.ts';
import type { GoogleErrorKind } from '../google/http.ts';
import { findTagged } from '../vault/find.ts';
import type { GmailMail, GmailRun } from '../vault/formats.ts';
import type { OpenVault } from '../vault/open.ts';
import { findDuplicate, uploadTo } from '../vault/ops/files.ts';
import { prefsOf } from '../vault/privateStore.ts';
import { headerOf, isWanted } from './match.ts';
import { isPdf, nameOf, pdfParts } from './parts.ts';
import { progress } from './progress.ts';
import { searchFor } from './query.ts';
import { accountsOf, aliasOf, periodOf, saveRun } from './rules.ts';
import type { GmailAccount } from './rules.ts';
import { t } from './strings.ts';

/** Mails that are read from Gmail at once. */
const AT_ONCE = 4;
/** An import that ends without notice repeats at most so many, and adds none of them twice. */
const SAVE_EVERY = 10;
/** As many mails are kept to be shown. */
const SHOWN = 50;

/**
 * Gmail keeps spam that long. What somebody takes out of it keeps its date, so the search looks
 * back as far.
 */
const LATE_MS = 30 * 86_400_000;

const messageTag = (id: string, { partId }: { partId: string }) => `${id}:${partId}`;

/** Gmail has no answer to this one request, now or later. */
const isHopeless = (error: unknown) =>
  error instanceof GoogleError && ['no-access', 'invalid'].includes(error.kind);

/** Results in the order of `items`, with a few being fetched ahead. */
async function* inOrder<T, R>(items: T[], load: (item: T) => Promise<R>): AsyncGenerator<R> {
  const ahead: Promise<R>[] = [];
  for (const item of items) {
    const result = load(item);
    // Whoever waits for its turn learns of a failure then.
    result.catch(() => {});
    ahead.push(result);
    if (ahead.length === AT_ONCE) yield await (ahead.shift() as Promise<R>);
  }
  for (const result of ahead) yield await result;
}

/**
 * Tags of everything that has come from Gmail, whatever became of it. Drive is asked, because the
 * cache may not know yet what an interrupted import has added. What somebody has put into the
 * trash must not come back.
 */
async function importedBefore(v: OpenVault): Promise<Set<string>> {
  const tags = { kind: 'file', src: 'gmail' } as const;
  const [here, trashed] = await Promise.all([
    findTagged(v, tags),
    findTagged(v, tags, { trashed: true }),
  ]);
  await v.feed.ingest(here.filter(({ id }) => !v.model.item(id)));
  return new Set([...here, ...trashed].flatMap((item) => item.appProperties?.['vf.msg'] ?? []));
}

interface Fetched {
  message: GmailMessage;
  /** Null for one that Gmail cannot give. */
  files: { part: GmailPart & { partId: string }; bytes: Bytes | null }[];
}

type Wanted = Parameters<typeof isWanted>[1];

async function fetchMail(
  gmail: Gmail,
  id: string,
  { wanted, known }: { wanted: Wanted; known: ReadonlySet<string> },
): Promise<Fetched | null> {
  const open = async (part: Fetched['files'][number]['part']) => {
    const { attachmentId, data } = part.body ?? {};
    try {
      if (attachmentId !== undefined) return await gmail.attachment(id, attachmentId);
      return data === undefined ? null : b64url.decode(data);
    } catch (error) {
      if (isHopeless(error)) return null;
      throw error;
    }
  };
  let message: GmailMessage;
  try {
    message = await gmail.message(id);
  } catch (error) {
    // Deleted since the search.
    if (isHopeless(error)) return null;
    throw error;
  }
  const { labelIds, payload } = message;
  if (labelIds?.includes('DRAFT') || !isWanted(payload, wanted)) return { message, files: [] };
  const parts = pdfParts(payload).filter((part) => !known.has(messageTag(id, part)));
  const files = await Promise.all(parts.map(async (part) => ({ part, bytes: await open(part) })));
  return { message, files };
}

async function addFiles(
  v: OpenVault,
  { message, files }: Fetched,
  stop: AbortSignal,
): Promise<GmailMail | null> {
  if (files.length === 0) return null;
  const { id, internalDate, payload } = message;
  const subject = headerOf(payload, 'subject');
  const add = async ({ part, bytes }: Fetched['files'][number]) => {
    const name = nameOf(part.filename, subject, t('unnamed'));
    if (!bytes) return { name, outcome: 'unreadable' as const };
    if (!isPdf(bytes)) return { name, outcome: 'not-pdf' as const };
    const file = new File([bytes], name, { type: 'application/pdf' });
    const same = await findDuplicate(v, file);
    if (same) return { name, outcome: 'known' as const, fileId: same.id };
    const o = { source: 'gmail', msg: messageTag(id, part), signal: stop };
    return { name, outcome: 'added' as const, fileId: await uploadTo(v, { to: 'inbox' }, file, o) };
  };
  const results: GmailMail['files'] = [];
  // One by one, or two mails with the same document would both find none there.
  for (const file of files) results.push(await add(file));
  const at = new Date(Number(internalDate)).toISOString();
  return { id, from: headerOf(payload, 'from'), subject, at, files: results };
}

const REASONS: Partial<Record<GoogleErrorKind, NonNullable<GmailRun['stopped']>>> = {
  unauthorized: 'expired',
  scope: 'refused',
  policy: 'refused',
  offline: 'offline',
  rate: 'busy',
  quota: 'full',
};

const reasonOf = (error: unknown) =>
  (error instanceof GoogleError && REASONS[error.kind]) || 'failed';

/** The oldest first, so that everything before the last one saved is done. */
async function importAccount(
  v: OpenVault,
  { email, settings, run: last }: GmailAccount,
  token: string,
  stop: AbortSignal,
): Promise<void> {
  const { app } = v;
  const { list, version } = settings;
  const { http } = app;
  const prefs = prefsOf(app);
  // Ends what is being fetched ahead once a mail fails.
  const ended = new AbortController();
  const both = AbortSignal.any([stop, ended.signal]);
  /** Once the account is removed or has other rules, nothing more may come because of these. */
  const unwatch = prefs.value.subscribe((now) => {
    const present = accountsOf(now, v.id).find((one) => one.email === email);
    if (present?.settings.version !== version) ended.abort(new Error('the rules have changed'));
  });
  const gmail = createGmail({ http, token, signal: both });
  const alias = aliasOf(email, settings);
  const { seenTo, seen } = last?.version === version ? last : { seenTo: null, seen: [] };
  const run: GmailRun = { version, seenTo, seen, at: '', left: 0, stopped: null, mails: [] };
  /** When each mail arrived that this import has looked at. */
  const times = new Map<string, number>();
  const show = (done: number, total: number | null) => {
    progress.value = { vaultId: v.id, email, done, total };
  };
  const save = (stopped: GmailRun['stopped'] = null) => {
    const at = new Date(app.clock.now()).toISOString();
    const from = (run.seenTo ?? 0) - LATE_MS;
    const recent = [...times].filter(([, time]) => time >= from).map(([id]) => id);
    return saveRun(app, v.id, email, {
      ...run,
      at,
      stopped,
      seen: [...run.seen, ...recent],
      mails: run.mails.slice(0, SHOWN),
    });
  };

  show(0, null);
  try {
    const { after, before } = periodOf(settings, app.clock.now());
    const from = seenTo === null ? after : Math.max(after, seenTo - LATE_MS);
    const found = (
      await gmail.search(searchFor({ after: from, before, list, alias }))
    ).toReversed();
    const known = new Set(seen);
    // Those that the search does not find any more are too old for the next one too.
    run.seen = found.filter((id) => known.has(id));
    const ids = found.filter((id) => !known.has(id));
    run.left = ids.length;
    show(0, ids.length);
    const o = { wanted: { list, account: email, alias }, known: await importedBefore(v) };
    for await (const mail of inOrder(ids, (id) => fetchMail(gmail, id, o))) {
      const added = mail && (await addFiles(v, mail, both));
      if (added) run.mails.unshift(added);
      if (mail) {
        const time = Number(mail.message.internalDate);
        times.set(mail.message.id, time);
        run.seenTo = Math.max(run.seenTo ?? 0, time);
      }
      run.left -= 1;
      const done = ids.length - run.left;
      show(done, ids.length);
      if (run.left > 0 && done % SAVE_EVERY === 0) await save();
    }
    await save();
  } catch (error) {
    stop.throwIfAborted();
    if (ended.signal.aborted) return;
    console.warn(error);
    const reason = reasonOf(error);
    if (reason === 'expired') endGmailSession(app, email);
    await save(reason);
  } finally {
    unwatch();
    ended.abort();
    progress.value = null;
  }
}

/**
 * Imports from the accounts whose mailbox is open in this tab, by default from all of them. It
 * never opens Google's window. How it went is in the preferences, so it rejects only when the
 * household or the session ends.
 */
export async function importMail(
  v: OpenVault,
  signalled: AbortSignal,
  only?: string,
): Promise<void> {
  const { app } = v;
  const stop = AbortSignal.any([signalled, app.auth.session()]);
  await app.locks.run(`gmail:${v.id}`, async () => {
    stop.throwIfAborted();
    // Another tab or device may have gone on in the meantime.
    const accounts = accountsOf(await prefsOf(app).load(), v.id);
    for (const account of accounts) {
      if (only !== undefined && account.email !== only) continue;
      const token = gmailToken(app, account.email);
      if (token !== null) await importAccount(v, account, token, stop);
    }
  });
}
