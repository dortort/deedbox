import { useLayoutEffect } from 'preact/hooks';
import { holdTyped } from '../core/unsaved.ts';

/** For a form that keeps what is typed to itself until somebody saves it. */
export function useUnsaved(isDirty: boolean): void {
  useLayoutEffect(() => (isDirty ? holdTyped() : undefined), [isDirty]);
}
