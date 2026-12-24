import type { VNode } from 'preact';

export type IconName =
  | 'home'
  | 'search'
  | 'add'
  | 'ask'
  | 'more'
  | 'inbox'
  | 'file'
  | 'folder'
  | 'reminder'
  | 'activity'
  | 'people'
  | 'link'
  | 'settings'
  | 'edit'
  | 'trash'
  | 'close';

export function Icon(p: { name: IconName }): VNode {
  throw new Error('not implemented');
}
