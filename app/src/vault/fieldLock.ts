import { signal } from '@preact/signals';
import type { Signal } from '@preact/signals';
import { LockedFields } from '../core/errors.ts';
import type { Json } from '../core/json.ts';
import type { FieldValue, Register, Sealed, VaultDoc } from './formats.ts';
import type { Page } from './model.ts';

export interface FieldLock {
  kid: string;
  seal(scopeId: string, key: string, value: Json): Promise<Sealed>;
  open(scopeId: string, key: string, sealed: Sealed): Promise<Json>;
}

/** Whether what is written now has to be sealed. */
export function isLocking(vault: Pick<VaultDoc, 'locks'> | null): boolean {
  const locks = vault?.locks;
  return !!locks?.v && !locks.del && locks.v.off !== true;
}

export type FieldRead<T> = { state: 'value'; v: T } | { state: 'locked' } | { state: 'empty' };

export const fieldLock: Signal<FieldLock | null> = signal(null);

export const requestUnlock: Signal<(() => Promise<boolean>) | null> = signal(null);

/** Opened values live as long as the lock that opened them. */
const memories = new WeakMap<
  FieldLock,
  { opened: Signal<Map<string, Json>>; asked: Map<string, Promise<void>> }
>();

function memoryOf(lock: FieldLock) {
  let memory = memories.get(lock);
  if (!memory) memories.set(lock, (memory = { opened: signal(new Map()), asked: new Map() }));
  return memory;
}

type Asked = Parameters<FieldLock['open']>;

const idOf = ([scopeId, key, { k, n, c }]: Asked) => [scopeId, key, k, n, c].join('\0');

/** Tries each value once. */
function openInto(lock: FieldLock, given: Asked): Promise<void> {
  const { opened, asked } = memoryOf(lock);
  const id = idOf(given);
  const open = async () => {
    try {
      const value = await lock.open(...given);
      opened.value = new Map([...opened.peek(), [id, value]]);
    } catch {
      // Sealed with a key that is gone. It stays locked, and asking again would not help.
    }
  };
  let opening = asked.get(id);
  if (!opening) asked.set(id, (opening = open()));
  return opening;
}

function read<T>(scopeId: string, key: string, register: Register<T> | undefined): FieldRead<T> {
  if (!register || register.del) return { state: 'empty' };
  if (!register.e)
    return register.v === null ? { state: 'empty' } : { state: 'value', v: register.v };
  const lock = fieldLock.value;
  if (!lock) return { state: 'locked' };
  const given: Asked = [scopeId, key, register.e];
  const value = memoryOf(lock).opened.value.get(idOf(given));
  if (value !== undefined) return { state: 'value', v: value as T };
  void openInto(lock, given);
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

/**
 * Waits until the sealed values of a record can be read. False when some of them stay locked, for
 * whoever must know all of them, for example to find copies of them in a text.
 */
export async function openSealed({ id, doc }: Page): Promise<boolean> {
  const { fields, accountNumbers } = doc;
  const sealed = [
    ...Object.entries(fields),
    ...Object.entries(accountNumbers).map(([key, register]) => [numberKey(key), register] as const),
  ].flatMap(([key, { del, e }]): Asked[] => (e && !del ? [[id, key, e]] : []));
  if (sealed.length === 0) return true;
  const lock = fieldLock.peek();
  if (!lock) return false;
  await Promise.all(sealed.map((given) => openInto(lock, given)));
  const { opened } = memoryOf(lock);
  return sealed.every((given) => opened.peek().has(idOf(given)));
}

export async function sealValue(scopeId: string, key: string, value: Json): Promise<Sealed> {
  const lock = fieldLock.value;
  if (!lock) throw new LockedFields();
  return lock.seal(scopeId, key, value);
}
