import { effect } from '@preact/signals';
import { pageType } from '@deedbox/registry';
import { providerHere } from '../ai/active.ts';
import { suggestWithModel } from '../ai/extract.ts';
import { activeProvider, AiError } from '../ai/types.ts';
import type { AiProvider } from '../ai/types.ts';
import type { Json } from '../core/json.ts';
import { GoogleError } from '../google/http.ts';
import type { DocText, Suggestion } from '../pipeline/types.ts';
import { readDocument } from '../pipeline/read.ts';
import { DocumentError } from '../preview/problem.ts';
import { autoReminders } from '../reminders/auto.ts';
import { loadModel } from '../suggest/embed.ts';
import { suggestLocal } from '../suggest/local.ts';
import { coverQuotes, isInPasswords } from '../suggest/secrets.ts';
import { isMissing, isPassing, revision } from '../sync/converge.ts';
import { openContent } from '../vault/content.ts';
import { fieldLock } from '../vault/fieldLock.ts';
import type { Register } from '../vault/formats.ts';
import type { VaultFile } from '../vault/model.ts';
import type { OpenVault } from '../vault/open.ts';
import { prefsOf } from '../vault/privateStore.ts';
import {
  areSuggestionsOn,
  dropExtractions,
  editExtraction,
  editKnown,
  extractionOf,
  extractionsOf,
  READING_LIFE,
  refreshExtractions,
} from './extraction.ts';
import type { Extraction } from './extraction.ts';
import { LEFT_OUT, sealFields } from './plan.ts';

/** The rest of what a run needs. Tests give their own. */
export interface ReadParts {
  readDocument: typeof readDocument;
}

const AT_ONCE = 2;
/** A file that was being read each time Deedbox ended may be what ended it. */
const MOST_TRIES = 3;
/** For an AI service that is turned on and still starting, right after the app was opened. */
const START_TIME = 10_000;

/** What this browser was reading when its tab was closed. Other devices cannot know. */
const claimsOf = (v: OpenVault) => `reading/${v.id}`;

const nowOf = (v: OpenVault) => v.app.clock.now() + v.app.http.serverOffset();

/** The files of such claims, and how often this browser has begun to read them. */
async function abandonedIn(v: OpenVault): Promise<Map<string, number>> {
  const claims = await v.app.cache.loadVault(claimsOf(v));
  return new Map(claims.map(({ item, doc }) => [item.id, (doc as { tries: number }).tries]));
}

/** For how long somebody else may still be at it. */
function heldFor(v: OpenVault, { doc }: Extraction): number {
  if (doc.status?.v !== 'reading') return 0;
  return Date.parse(doc.status.t) + READING_LIFE - nowOf(v);
}

/** What still has to be read, with what somebody asked for first. */
function dueFiles(v: OpenVault, abandoned: ReadonlyMap<string, number>): VaultFile[] {
  const all = extractionsOf(v);
  const isOn = areSuggestionsOn(v.app);
  const due = [...v.model.files.peek().values()].filter(({ id, can, status }) => {
    const extraction = all.get(id);
    if (!can.canEdit) return false;
    if (!extraction) return isOn && status === 'inbox';
    const { accepted, status: found } = extraction.doc;
    if (accepted?.v) return false;
    if (found?.v === 'reading') return abandoned.has(id) || heldFor(v, extraction) <= 0;
    return !found?.v;
  });
  return due.toSorted((a, b) => Number(all.has(b.id)) - Number(all.has(a.id)));
}

/** Reads what nobody has read, two files at a time, and stores a suggestion for each. */
export async function readInbox(
  v: OpenVault,
  signal: AbortSignal,
  parts: ReadParts = { readDocument },
): Promise<void> {
  if (!v.editable.peek()) return;
  await prefsOf(v.app).load();
  const abandoned = await abandonedIn(v);
  if (dueFiles(v, abandoned).length > 0) {
    await refreshExtractions(v);
    await loadModel();
    const ai = await startedProvider(v, signal);
    const taken = new Set<string>();
    const work = async () => {
      for (;;) {
        signal.throwIfAborted();
        // Looked up again each time, because what somebody asks for goes first.
        const next = dueFiles(v, abandoned).find(({ id }) => !taken.has(id));
        if (!next) return;
        taken.add(next.id);
        const isResumed = extractionOf(v, next.id)?.doc.status?.v === 'reading';
        const tries = (isResumed ? (abandoned.get(next.id) ?? 0) : 0) + 1;
        await readOne(v, next, { ai, signal, tries, ...parts });
      }
    };
    const ended = await Promise.allSettled(Array.from({ length: AT_ONCE }, work));
    const failure = ended.find((one) => one.status === 'rejected')?.reason as unknown;
    // It runs again once the connection is back.
    if (failure instanceof GoogleError && failure.kind === 'offline') return;
    if (failure !== undefined) throw failure;
  }
  comeBack(v, signal);
}

/** For files that another device may never finish. */
function comeBack(v: OpenVault, signal: AbortSignal): void {
  const waits = [...extractionsOf(v).values()].map((one) => heldFor(v, one)).filter((n) => n > 0);
  if (waits.length === 0) return;
  v.app.clock.sleep(Math.min(...waits) + 1, signal).then(
    () => v.app.jobs.peek()?.request('inbox-read'),
    () => {},
  );
}

function startedProvider(v: OpenVault, signal: AbortSignal): Promise<AiProvider | null> {
  if (providerHere.peek() === null || activeProvider.peek()) {
    return Promise.resolve(activeProvider.peek());
  }
  return new Promise((resolve) => {
    const waited = new AbortController();
    const stop = effect(() => {
      if (!activeProvider.value) return;
      waited.abort();
    });
    const finish = () => {
      stop();
      resolve(activeProvider.peek());
    };
    v.app.clock.sleep(START_TIME, AbortSignal.any([signal, waited.signal])).then(finish, finish);
  });
}

type Tools = ReadParts & { ai: AiProvider | null; signal: AbortSignal; tries: number };

/** Whether the same request can work once the connection or the sign-in is back. */
const isForNow = (error: unknown) =>
  isPassing(error) || (error instanceof GoogleError && error.kind === 'unauthorized');

async function readOne(v: OpenVault, file: VaultFile, tools: Tools): Promise<void> {
  const { cache } = v.app;
  const { id } = file;
  const claim = { item: file.item, doc: { tries: tools.tries } };
  await cache.apply(claimsOf(v), { put: [claim], remove: [] });
  await editExtraction(v, id, (e) => {
    // Anew, also over a claim that somebody has given up.
    e.del(['status']);
    e.set(['status'], 'reading');
  });
  const mine = extractionOf(v, id)?.doc.status;
  try {
    const { error, status, suggestion } = await read(v, file, tools);
    const fields = await stored(v, id, suggestion.fields);
    await refreshOne(v, id);
    await conclude(v, file, mine, (e, current) => {
      e.set(['suggestion'], { ...suggestion, fields } as unknown as Json);
      if (error !== null) e.set(['error'], error);
      else if (current.error?.v) e.del(['error']);
      e.set(['status'], status);
    });
  } catch (error) {
    if (tools.signal.aborted) {
      // The household is closed. The next run on this device starts over, and this one was no fault
      // of the file.
      const left = { ...claim, doc: { tries: tools.tries - 1 } };
      await cache.apply(claimsOf(v), { put: [left], remove: [] });
      throw error;
    }
    if (isMissing(error)) {
      // Somebody deleted it meanwhile.
      await dropExtractions(v, id);
    } else if (error instanceof GoogleError) {
      await conclude(v, file, mine, (e) => e.del(['status']));
      throw error;
    } else {
      // One file that defeats a reader must not hold up the others.
      console.warn(error);
      await conclude(v, file, mine, (e) => {
        e.set(['error'], 'broken');
        e.set(['status'], 'failed');
      });
    }
  }
  await cache.apply(claimsOf(v), { put: [], remove: [id] });
}

/** What other devices have done with a file while it was read here. */
async function refreshOne(v: OpenVault, fileId: string): Promise<void> {
  try {
    await refreshExtractions(v, fileId);
    await v.feed.ingest([fileId]);
  } catch (error) {
    // Then what this device knows has to do, or a minute of reading would be lost.
    if (!isForNow(error)) throw error;
  }
}

/**
 * Writes what came of reading a file. Not when somebody has filed it, deleted it or asked for
 * another reading meanwhile, and nothing about a content that is not there any more.
 */
async function conclude(
  v: OpenVault,
  file: VaultFile,
  mine: Register<unknown> | undefined,
  change: Parameters<typeof editKnown>[2],
): Promise<void> {
  const now = v.model.files.peek().get(file.id);
  await editKnown(v, file.id, (e, current) => {
    const { accepted, status } = current;
    if (accepted?.v || status?.t !== mine?.t || status?.by !== mine?.by) return;
    if (now && revision(now.item) !== revision(file.item)) e.del(['status']);
    else change(e, current);
  });
}

interface Outcome {
  suggestion: Suggestion;
  status: 'ready' | 'failed';
  /**
   * A `DocumentProblem`, `refused` when Drive does not hand the file out, `interrupted` when this
   * browser ended each time it read it, or `ai:` and an `AiErrorKind` when only the AI service
   * failed.
   */
  error: string | null;
}

/** Why a file cannot be read. Rejects with what is no fault of the file. */
async function problemOf(v: OpenVault, fileId: string, error: unknown): Promise<string> {
  if (error instanceof DocumentError) return error.problem;
  if (!(error instanceof GoogleError) || isForNow(error)) throw error;
  if (isMissing(error)) {
    await v.feed.ingest([fileId]);
    if (!v.model.files.peek().has(fileId)) throw error;
  }
  return 'refused';
}

async function read(
  v: OpenVault,
  file: VaultFile,
  { ai, readDocument: open, signal, tries }: Tools,
): Promise<Outcome> {
  const { id, item } = file;
  let text: DocText = { pages: [], truncated: false };
  let problem = tries > MOST_TRIES ? 'interrupted' : null;
  if (problem === null) {
    try {
      text = await open(await openContent(v, id, signal), item.mimeType, { signal });
    } catch (error) {
      signal.throwIfAborted();
      problem = await problemOf(v, id, error);
    }
  }
  // The name alone may say what it is.
  const local = await suggestLocal(v, text, item.name);
  if (problem !== null) return { suggestion: local, status: 'failed', error: problem };
  if (!ai || text.pages.length === 0 || isInPasswords(v, file)) {
    return { suggestion: local, status: 'ready', error: null };
  }
  try {
    const suggestion = await suggestWithModel(ai, v, text, local, signal);
    return { suggestion: withRules(suggestion), status: 'ready', error: null };
  } catch (error) {
    if (!(error instanceof AiError)) throw error;
    return { suggestion: local, status: 'ready', error: `ai:${error.kind}` };
  }
}

/** A date that only the AI service found calls for a reminder too. */
function withRules(s: Suggestion): Suggestion {
  const type = pageType(s.pageType ?? '');
  if (!type) return s;
  const values = Object.fromEntries(s.fields.map(({ key, value }) => [key, value]));
  const rules = autoReminders(type, values).map(({ due, ruleId, title }) => ({
    ruleId,
    title,
    due,
  }));
  const dates = new Set(rules.map(({ due }) => due));
  const others = s.reminders.filter(({ due, ruleId }) => ruleId === null && !dates.has(due));
  return { ...s, reminders: [...rules, ...others] };
}

/** Sealed, or left out when this device cannot seal now. */
async function stored(
  v: OpenVault,
  fileId: string,
  found: Suggestion['fields'],
): Promise<Suggestion['fields']> {
  const fields = coverQuotes(found);
  if (!v.model.locked.peek() || fieldLock.peek()) return sealFields(v, fileId, fields);
  return fields.map((field) =>
    field.sensitive ? { ...field, value: null, quote: null, warning: LEFT_OUT } : field,
  );
}

/** Reads a file again, also one that is filed. The result waits for a review as in the Inbox. */
export async function readAgain(v: OpenVault, fileId: string): Promise<void> {
  await refreshExtractions(v, fileId);
  await editExtraction(v, fileId, (e, current) => {
    if (current?.status?.v) e.del(['status']);
  });
  // Its result shows in the document. A failure shows in the banner for jobs.
  v.app.jobs
    .peek()
    ?.request('inbox-read')
    .catch(() => {});
}
