import { b64url } from '../core/crypto.ts';
import { canonicalJson } from '../core/json.ts';
import { live } from '../sync/registers.ts';
import type { AccessDoc } from '../vault/formats.ts';
import { oldestFirst } from '../vault/model.ts';
import type { VaultFile } from '../vault/model.ts';
import type { OpenVault } from '../vault/open.ts';
import { readTags } from '../vault/tags.ts';

export function isSummary({ item }: VaultFile): boolean {
  return readTags(item.appProperties)?.src === 'summary';
}

/** At the top of the household. A copy that somebody has filed in a record stays as it is. */
export function rootSummaries(v: OpenVault): VaultFile[] {
  return [...v.model.files.value.values()]
    .filter((file) => isSummary(file) && file.item.parents?.includes(v.id))
    .toSorted((a, b) => oldestFirst(a.item, b.item));
}

export const savedSummary = (v: OpenVault): VaultFile | null => rootSummaries(v)[0] ?? null;

const byId = (a: { id: string }, b: { id: string }) => (a.id < b.id ? -1 : 1);

/**
 * Without what was agreed about legacy access, which no summary tells. Its kit comes with a new
 * summary, and to note that the kit was made must not put that summary out of date.
 */
const accessOf = (doc: AccessDoc | null) =>
  Object.entries(live(doc?.members ?? {})).map(([id, { v }]) => [id, { ...v, legacy: undefined }]);

/** All that a summary is made from, as a text that is the same on every device. It reads signals. */
export function sourceOf({ model }: OpenVault): string {
  const vault = model.vault.value;
  return canonicalJson({
    name: vault?.name.v,
    order: vault?.order,
    access: accessOf(model.system<AccessDoc>('access').value),
    pages: [...model.pages.value.values()].toSorted(byId).map(({ doc }) => doc),
    files: [...model.files.value.values()]
      .filter((file) => !isSummary(file))
      .toSorted(byId)
      .map(({ id, item, pageId, status }) => [id, item.name, pageId, status]),
  });
}

/** Short enough for a tag. It tells nothing about what it was made from. */
export async function hashOf(source: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(source));
  return b64url.encode(new Uint8Array(digest));
}
