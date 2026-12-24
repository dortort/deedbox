import { expect, it } from 'vitest';
import type { ActivityEvent } from '../../vault/formats.ts';
import type { OpenVault } from '../../vault/open.ts';
import { activity } from './activity.ts';

const v = {
  model: { files: { value: new Map([['f1', { item: { name: 'Policy.pdf' } }]]) } },
} as unknown as OpenVault;
const filed = { id: 'e', t: '2027', by: 'ann', type: 'inbox.accept', file: 'f1', page: 'p' };
const told = (e: ActivityEvent) => activity['inbox.accept']?.(e, v);

it('says which document was filed where', () => {
  expect(told({ ...filed, title: 'Volvo' })).toBe('Filed Policy.pdf in Volvo from the Inbox');
  expect(told({ ...filed, title: 'Volvo', file: 'gone' })).toBe(
    'Filed a document in Volvo from the Inbox',
  );
});

it('names neither the record nor the document for Passwords', () => {
  expect(told(filed)).toBe('Filed a document from the Inbox');
});
