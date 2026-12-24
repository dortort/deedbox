import { signal } from '@preact/signals';
import type { Signal } from '@preact/signals';
import type { Json } from '../core/json.ts';
import type { FieldValue, Sealed } from './formats.ts';
import type { Page } from './model.ts';

export interface FieldLock {
  kid: string;
  seal(scopeId: string, key: string, value: Json): Promise<Sealed>;
  open(scopeId: string, key: string, sealed: Sealed): Promise<Json>;
}

export type FieldRead<T> = { state: 'value'; v: T } | { state: 'locked' } | { state: 'empty' };

export const fieldLock: Signal<FieldLock | null> = signal(null);

export const requestUnlock: Signal<(() => Promise<boolean>) | null> = signal(null);

export function readField(page: Page, key: string): FieldRead<FieldValue> {
  throw new Error('not implemented');
}

export function readAccountNumber(page: Page, accountId: string): FieldRead<string> {
  throw new Error('not implemented');
}

export function sealValue(scopeId: string, key: string, value: Json): Promise<Sealed> {
  throw new Error('not implemented');
}
