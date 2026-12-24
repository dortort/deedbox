import { makeZip } from 'client-zip';
import { untilAborted } from '../core/reusable.ts';
import { GoogleError } from '../google/http.ts';
import { sizeOf } from '../preview/download.ts';
import { buildSummary } from '../summary/build.ts';
import { createTexts } from '../summary/document/texts.ts';
import type { OpenVault } from '../vault/open.ts';
import { download } from './download.ts';
import { planExport } from './plan.ts';
import type { Plan, PlannedFile } from './plan.ts';
import { contactsOf, recordsOf } from './records.ts';
import type { Exporting } from './records.ts';
import { t } from './strings.ts';

/** So many documents are on their way at once, unless they are large. */
const AHEAD = 3;
const LARGE = 20 * 1024 ** 2;

export interface ExportProgress {
  step: 'summary' | 'files' | 'finishing';
  /** How much of the summary there is, from 0 to 1. Null until its first page is written. */
  fraction: number | null;
  files: number;
  bytes: number;
}

export type Reason = 'gone' | 'google' | 'broken' | 'unmade' | 'unreadable';

/** Something that should be in the ZIP and is not. */
export interface Missing {
  path: string;
  reason: Reason;
  link?: string;
}

export interface ExportOptions {
  /** The name of the household, as people see it. */
  name: string;
  /** Whether account numbers, codes and passwords are in it, and the documents under Passwords. */
  sensitive: boolean;
  onProgress?: (progress: ExportProgress) => void;
}

export interface Export {
  /** Nothing is downloaded before somebody reads it. It fails as a whole when Google is out of reach. */
  zip: ReadableStream<Uint8Array>;
  /** Complete once the ZIP is. */
  missing: readonly Missing[];
}

/** Why one document stays out. Null when none of them could be read any more. */
async function reasonOf(
  v: OpenVault,
  { id }: PlannedFile['file'],
  error: unknown,
  signal: AbortSignal,
): Promise<Reason | null> {
  if (!(error instanceof GoogleError)) return null;
  if (error.kind === 'unauthorized' || error.kind === 'scope') return null;
  if (error.kind === 'no-access') return 'gone';
  if (error.kind === 'offline') {
    // Either the connection is gone, or only this file does not get through.
    try {
      await untilAborted(v.app.drive.get(id), signal);
    } catch (other) {
      signal.throwIfAborted();
      if (other instanceof GoogleError && other.kind === 'offline') return null;
    }
  }
  return error.reason === 'fileNotDownloadable' ? 'google' : 'broken';
}

/** In their order, with some of the next ones already begun. */
async function* begunAhead<T>(
  files: readonly PlannedFile[],
  load: (file: PlannedFile) => Promise<T>,
): AsyncGenerator<T> {
  const begun: Promise<T>[] = [];
  let next = 0;
  const mayBegin = (one: PlannedFile) =>
    begun.length === 0 || (begun.length < AHEAD && sizeOf(one.file) <= LARGE);
  for (;;) {
    for (let one = files[next]; one && mayBegin(one); one = files[next]) {
      const loading = load(one);
      // Whoever waits for it hears of a failure. Nobody does once the export has stopped.
      loading.catch(() => {});
      begun.push(loading);
      next += 1;
    }
    const first = begun.shift();
    if (!first) return;
    yield await first;
  }
}

function listText(missing: readonly Missing[], { leftOut }: Plan): string {
  const lines = [
    ...missing.map(({ link, path, reason }) => [path, t(reason), link ?? '']),
    ...leftOut.map(({ path }) => [path, t('secret')]),
  ];
  const entries = lines.map((parts) => parts.filter(Boolean).join('\r\n'));
  // Editors on Windows show line ends and other alphabets right only like this.
  return `\uFEFF${[t('listIntro'), ...entries].join('\r\n\r\n')}\r\n`;
}

/** Everything this person can see in the household, as one ZIP that is made while it is read. */
export function exportHousehold(v: OpenVault, o: ExportOptions, given: AbortSignal): Export {
  const missing: Missing[] = [];
  const stopped = new AbortController();
  const signal = AbortSignal.any([given, stopped.signal]);
  const progress: ExportProgress = { step: 'files', fraction: null, files: 0, bytes: 0 };
  const tell = (change: Partial<ExportProgress>) => {
    Object.assign(progress, change);
    if (!signal.aborted) o.onProgress?.({ ...progress });
  };

  const onBytes = (count: number) => tell({ bytes: progress.bytes + count });

  async function summary(path: string): Promise<Blob | null> {
    tell({ step: 'summary' });
    try {
      const onProgress = (fraction: number) => tell({ fraction });
      return await untilAborted(
        buildSummary(v, { sensitive: o.sensitive, onProgress }, signal),
        signal,
      );
    } catch (error) {
      signal.throwIfAborted();
      // The documents matter more than a summary of them.
      console.warn(error);
      missing.push({ path, reason: 'unmade' });
      return null;
    }
  }

  function madeContacts(exporting: Exporting): string | null {
    try {
      return contactsOf(exporting);
    } catch (error) {
      console.warn(error);
      missing.push({ path: exporting.plan.contacts, reason: 'unmade' });
      return null;
    }
  }

  /** Whatever is left in its document, for somebody who can repair it. */
  async function* remains({ unreadable }: Plan) {
    for (const { path, record } of unreadable) {
      const { item, link } = record;
      missing.push({ path, reason: 'unreadable', ...(link !== undefined && { link }) });
      // Nobody can tell what in it is sensitive.
      if (!o.sensitive) continue;
      try {
        const input = await download(v, item, { signal, onBytes: () => {} });
        yield { name: `${path}/${item.name}`, input, lastModified: item.modifiedTime };
      } catch (error) {
        signal.throwIfAborted();
        console.warn(error);
      }
    }
  }

  async function* entries() {
    try {
      const contents = { sensitive: o.sensitive, keepLocked: false };
      const texts = await untilAborted(createTexts(v, contents), signal);
      const plan = planExport(v, texts, o.sensitive);
      const exporting = { v, texts, plan, sensitive: o.sensitive };
      // Now, because others may change the household while the documents are on their way.
      const records = recordsOf(exporting, o.name);
      const contacts = madeContacts(exporting);

      // A person who sees a part of the household has no summary anywhere else either.
      const pdf = v.role === 'partial' ? null : await summary(plan.summary);
      if (pdf) yield { name: plan.summary, input: pdf };
      if (contacts !== null) yield { name: plan.contacts, input: new Blob([contacts]) };

      tell({ step: 'files' });
      const copies = new Map(
        (await v.app.cache.blobs()).map(({ fileId, md5 }) => [fileId, md5] as const),
      );
      const load = async ({ file, path }: PlannedFile) => {
        const { id, item } = file;
        try {
          const isHere = item.md5Checksum !== undefined && copies.get(id) === item.md5Checksum;
          let input = isHere ? await v.app.cache.blob(id) : null;
          if (input) onBytes(input.size);
          else input = await download(v, item, { signal, onBytes });
          return { name: path, input, lastModified: item.modifiedTime };
        } catch (error) {
          signal.throwIfAborted();
          const reason = await reasonOf(v, file, error, signal);
          if (reason === null) throw error;
          console.warn(error);
          const link = item.webViewLink;
          missing.push({ path, reason, ...(link !== undefined && { link }) });
          return null;
        }
      };
      for await (const entry of begunAhead(plan.files, load)) {
        if (entry) yield entry;
        tell({ files: progress.files + 1 });
      }

      yield* remains(plan);

      tell({ step: 'finishing' });
      const absent = new Set([...missing, ...plan.leftOut].map(({ path }) => path));
      const json = JSON.stringify(
        records,
        (key, value: unknown) => (key === 'path' && absent.has(value as string) ? null : value),
        2,
      );
      yield { name: plan.records, input: new Blob([`${json}\n`]) };
      if (absent.size > 0) {
        yield { name: plan.list, input: new Blob([listText(missing, plan)]) };
      }
    } finally {
      stopped.abort();
    }
  }

  const made = makeZip(entries()).getReader();
  const zip = new ReadableStream<Uint8Array>({
    async pull(out) {
      const { done, value } = await made.read();
      if (done) out.close();
      else out.enqueue(value);
    },
    async cancel(reason) {
      // Or a full disk would show only after the document that is on its way has arrived.
      stopped.abort(reason);
      // What it was in the middle of ends with the same reason.
      await made.cancel(reason).catch(() => {});
    },
  });
  return { zip, missing };
}
