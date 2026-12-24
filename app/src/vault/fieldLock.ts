import { signal } from '@preact/signals';
import type { Signal } from '@preact/signals';
import { LockedFields } from '../core/errors.ts';
import type { Json } from '../core/json.ts';
import type { FieldValue, Register, Sealed } from './formats.ts';
import type { Page } from './model.ts';

export interface FieldLock {
  kid: string;
  seal(scopeId: string, key: string, value: Json): Promise<Sealed>;
  open(scopeId: string, key: string, sealed: Sealed): Promise<Json>;
}

export type FieldRead<T> = { state: 'value'; v: T } | { state: 'locked' } | { state: 'empty' };

export const fieldLock: Signal<FieldLock | null> = signal(null);

export const requestUnlock: Signal<(() => Promise<boolean>) | null> = signal(null);

/** Opened values live as long as the lock that opened them. */
const memories = new WeakMap<
  FieldLock,
  { opened: Signal<Map<string, Json>>; asked: Set<string> }
>();

function memoryOf(lock: FieldLock) {
  let memory = memories.get(lock);
  if (!memory) memories.set(lock, (memory = { opened: signal(new Map()), asked: new Set() }));
  return memory;
}

async function openInto(
  lock: FieldLock,
  id: string,
  [scopeId, key, sealed]: Parameters<FieldLock['open']>,
): Promise<void> {
  const { opened, asked } = memoryOf(lock);
  if (asked.has(id)) return;
  asked.add(id);
  try {
    const value = await lock.open(scopeId, key, sealed);
    opened.value = new Map([...opened.peek(), [id, value]]);
  } catch {
    // Sealed with a key that is gone. It stays locked, and asking again would not help.
  }
}

function read<T>(scopeId: string, key: string, register: Register<T> | undefined): FieldRead<T> {
  if (!register || register.del) return { state: 'empty' };
  if (!register.e)
    return register.v === null ? { state: 'empty' } : { state: 'value', v: register.v };
  const lock = fieldLock.value;
  if (!lock) return { state: 'locked' };
  const { k, n, c } = register.e;
  const id = [scopeId, key, k, n, c].join('\0');
  const value = memoryOf(lock).opened.value.get(id);
  if (value !== undefined) return { state: 'value', v: value as T };
  void openInto(lock, id, [scopeId, key, register.e]);
  return { state: 'locked' };
}

/** A sealed value reads as locked for a moment after unlocking. The signals tell when it is open. */
export function readField(page: Page, key: string): FieldRead<FieldValue> {
  return read(page.id, key, page.doc.fields[key]);
}

export function numberKey(accountId: string): string {
  return `account/${accountId}/number`;
}

export function readAccountNumber(page: Page, accountId: string): FieldRead<string> {
  return read(page.id, numberKey(accountId), page.doc.accountNumbers[accountId]);
}

export async function sealValue(scopeId: string, key: string, value: Json): Promise<Sealed> {
  const lock = fieldLock.value;
  if (!lock) throw new LockedFields();
  return lock.seal(scopeId, key, value);
}
