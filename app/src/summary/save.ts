import { replaceFile, uploadFile } from '../google/upload.ts';
import { findTagged } from '../vault/find.ts';
import type { OpenVault } from '../vault/open.ts';
import { writeTags } from '../vault/tags.ts';
import { buildSummary } from './build.ts';
import type { SummaryOptions } from './build.ts';
import { hashOf, rootSummaries, savedSummary, sourceOf } from './state.ts';

export const SUMMARY_NAME = 'Family summary.pdf';

/** Asks Drive, because another device may have saved one, or deleted the one that is known here. */
async function present(v: OpenVault) {
  const known = savedSummary(v);
  const found = await findTagged(v, { kind: 'file', src: 'summary' });
  await v.feed.ingest([...found, ...(known ? [known.id] : [])]);
  return savedSummary(v);
}

/** Devices that save at once each make a file, so all keep the oldest and trash the others. */
async function onlyOne(v: OpenVault, made: string): Promise<string> {
  const kept = await present(v);
  for (const { can, id } of rootSummaries(v)) {
    if (id === kept?.id || !can.canTrash) continue;
    await v.feed.ingest([await v.app.drive.update(id, { trashed: true })]);
  }
  return kept?.id ?? made;
}

/** Anyone who can open the folder can read it, so nothing that is locked goes into it. */
export async function saveSummary(
  v: OpenVault,
  options: Omit<SummaryOptions, 'keepLocked'>,
  signal: AbortSignal = new AbortController().signal,
): Promise<string> {
  const { drive, locks, upload } = v.app;
  const saved = (await locks.run(`summary:${v.id}`, async () => {
    // Taken first, so a change meanwhile makes the summary out of date, never the reverse.
    const source = sourceOf(v);
    const blob = await buildSummary(v, { ...options, keepLocked: true }, signal);
    options.onProgress?.(1);
    const hash = await hashOf(source);
    const file = new File([blob], SUMMARY_NAME, { type: 'application/pdf' });
    const old = await present(v);
    signal.throwIfAborted();
    const appProperties = writeTags({
      kind: 'file',
      vault: v.id,
      status: 'filed',
      src: 'summary',
      hash,
    });
    if (old) {
      await replaceFile(upload, old.id, file, { signal });
      await v.feed.ingest([await drive.update(old.id, { appProperties })]);
      return old.id;
    }
    const [id = ''] = await drive.ids(1);
    const create = { id, name: SUMMARY_NAME, parents: [v.id], appProperties };
    await v.feed.ingest([await uploadFile(upload, create, file, { signal })]);
    return onlyOne(v, id);
  })) as string;
  v.log({ type: 'summary.save', file: saved });
  return saved;
}
