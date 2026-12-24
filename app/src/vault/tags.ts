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
} as const;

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
  status?: 'inbox' | 'filed';
  src?: string;
  msg?: string;
  slot?: string;
}

/** Throws when a tag is longer than Drive accepts. */
export function writeTags(tags: Tags): Record<string, string> {
  throw new Error('not implemented');
}

export function readTags(appProperties: Record<string, string> | undefined): Tags | null {
  throw new Error('not implemented');
}
