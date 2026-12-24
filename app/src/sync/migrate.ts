import { signal } from '@preact/signals';
import type { ReadonlySignal } from '@preact/signals';
import type { Json } from '../core/json.ts';

export const CURRENT_SCHEMA = 1;

/** Key: the schema a document has. Value: turns it into the next one. Stamps must stay as they are. */
export const migrations: Record<number, (doc: Json) => Json> = {};

const behind = signal(false);

/** True once this build has met a document of a newer schema. Only a reload can help. */
export const fence: ReadonlySignal<boolean> = behind;

export function schemaOf(doc: Json | undefined): number {
  const schema =
    typeof doc === 'object' && doc !== null && !Array.isArray(doc) ? doc['schema'] : undefined;
  return typeof schema === 'number' ? schema : CURRENT_SCHEMA;
}

export function upcast(doc: Json, to = CURRENT_SCHEMA, steps = migrations): Json {
  if (schemaOf(doc) > to) behind.value = true;
  let current = doc;
  for (let schema = schemaOf(doc); schema < to; schema++) {
    const step = steps[schema];
    if (!step) throw new Error(`no migration from schema ${schema}`);
    current = step(current);
  }
  return current;
}
