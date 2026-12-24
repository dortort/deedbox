import { signal } from '@preact/signals';
import { expect, it } from 'vitest';
import { documentTypesOn } from './missing.ts';
import type { Page, VaultFile } from './model.ts';

const entry = (docType: string, linkedFrom?: string) => ({
  v: { docType, ...(linkedFrom !== undefined && { linkedFrom }) },
  t: '1',
  by: 'ann',
});
const page = {
  id: 'home',
  doc: {
    files: {
      here: entry('insurance.policy'),
      gone: entry('insurance.card'),
      linked: entry('insurance.declarations', 'car'),
    },
  },
} as unknown as Page;
const files = signal(new Map([['here', { id: 'here', pageId: 'home' } as VaultFile]]));

it('counts no entry whose file is gone', () => {
  expect([...documentTypesOn({ files }, page)]).toEqual(['insurance.policy']);
});

it('counts a linked file that somebody with a part of the household cannot see', () => {
  expect([...documentTypesOn({ files }, page, false)]).toEqual([
    'insurance.policy',
    'insurance.declarations',
  ]);
});
