import { categoryOf } from '@deedbox/registry';
import type { PageDoc } from './formats.ts';

export const TAG = {
  kind: 'vf.kind',
  vault: 'vf.vault',
  id: 'vf.id',
  cat: 'vf.cat',
  type: 'vf.type',
  status: 'vf.status',
  src: 'vf.src',
  msg: 'vf.msg',
  slot: 'vf.slot',
  doc: 'vf.doc',
  hash: 'vf.hash',
  from: 'vf.from',
} as const;

/** Drive hands the tags of a file on to its copies. They are about the original, so a copy starts with these. */
export const NO_TAGS = Object.fromEntries(
  Object.values(TAG).map((key) => [key, null]),
) as unknown as Record<string, string>;

export type TagKind =
  | 'vault'
  | 'vaultdoc'
  | 'inbox'
  | 'category'
  | 'page'
  | 'record'
  | 'folder'
  | 'file'
  | 'system'
  | 'access'
  | 'manifest'
  | 'extraction'
  | 'links'
  | 'linkcopy'
  | 'score'
  | 'activity'
  | 'shortcut';

export interface Tags {
  kind: TagKind;
  vault: string;
  id?: string;
  cat?: string;
  type?: string;
  /** `removed`: an Inbox file that its owner should trash. */
  status?: 'inbox' | 'filed' | 'removed';
  src?: string;
  msg?: string;
  slot?: string;
  /** On the root: the ID of `vault.json`, known before the file exists. */
  doc?: string;
  /** On the Family summary: tells whether the records still are what it was made from. */
  hash?: string;
  /** On a file copied from the Drive of a person: the ID of the original. */
  from?: string;
}

const MAX_BYTES = 124;

/** Throws when a tag is longer than Drive accepts. */
export function writeTags(tags: Tags): Record<string, string> {
  const written: Record<string, string> = {};
  for (const [name, value] of Object.entries(tags)) {
    if (value === undefined) continue;
    const key = TAG[name as keyof Tags];
    if (new TextEncoder().encode(key + value).length > MAX_BYTES) {
      throw new RangeError(`the tag ${key} is too long`);
    }
    written[key] = value;
  }
  return written;
}

export function readTags(appProperties: Record<string, string> | undefined): Tags | null {
  const tags = Object.entries(TAG).flatMap(([name, key]) => {
    const value = appProperties?.[key];
    return value === undefined ? [] : [[name, value]];
  });
  const { kind, vault, ...rest } = Object.fromEntries(tags) as Partial<Tags>;
  return kind && vault ? { kind, vault, ...rest } : null;
}

/** What turns the tags an item has into `tags`, or null when they are the same. */
export function changeTags(
  has: Record<string, string> = {},
  tags: Tags,
): Record<string, string | null> | null {
  const wanted = writeTags(tags);
  const changed = Object.values(TAG).filter((key) => has[key] !== wanted[key]);
  if (changed.length === 0) return null;
  return Object.fromEntries(changed.map((key) => [key, wanted[key] ?? null]));
}

export function recordTags(doc: Pick<PageDoc, 'id' | 'type'>, vault: string): Tags {
  const type = doc.type.v ?? '';
  const cat = categoryOf(type)?.id;
  return { kind: 'record', vault, id: doc.id, type, ...(cat && { cat }) };
}

/** A Drive query for the items with all of these tags. */
export function tagQuery(tags: Partial<Tags>): string {
  return Object.entries(tags)
    .map(([name, value]) => {
      const text = value.replaceAll(/['\\]/g, String.raw`\$&`);
      return `appProperties has { key='${TAG[name as keyof Tags]}' and value='${text}' }`;
    })
    .join(' and ');
}
