import { signal } from '@preact/signals';
import type { ReadonlySignal } from '@preact/signals';
import type { Json } from '../core/json.ts';

export const CURRENT_SCHEMA = 1;

/** Key: the schema a document has. Value: turns it into the next one. */
export const migrations: Record<number, (doc: Json) => Json> = {};

export const fence: ReadonlySignal<boolean> = signal(false);

export function upcast(doc: Json): Json {
  throw new Error('not implemented');
}
