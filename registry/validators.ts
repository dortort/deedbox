import type { FieldDef } from './index.ts';

export interface Found {
  kind: 'date' | 'iban' | 'vin' | 'mrz' | 'swift' | 'sortcode';
  value: string;
  start: number;
  end: number;
  warning?: string;
}

export function findAll(text: string): Found[] {
  throw new Error('not implemented');
}

export function validate(
  kind: NonNullable<FieldDef['validator']>,
  v: string,
): { ok: boolean; warning?: string; normal?: string } {
  throw new Error('not implemented');
}

export const ACCEPTED_TYPES: { mime: string; ext: string[] }[] = [];

export const MAX_FILE_BYTES: number = 5 * 1024 ** 3;
