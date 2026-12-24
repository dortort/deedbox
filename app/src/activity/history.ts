import type { ReadonlySignal } from '@preact/signals';
import type { Entry } from './merge.ts';
import type { Reader } from './reader.ts';

export interface History extends Pick<Reader, 'before' | 'error' | 'refresh' | 'more'> {
  /** The newest first. Null until they have been read once. */
  entries: ReadonlySignal<readonly Entry[] | null>;
  /** Reads what is new for as long as somebody looks, until the result is called. */
  follow(): () => void;
}
