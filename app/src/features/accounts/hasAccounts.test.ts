import { pageType } from '@deedbox/registry';
import { expect, it } from 'vitest';
import type { Page } from '../../vault/model.ts';
import { hasAccounts } from './hasAccounts.ts';

const pageWith = (type: string, accounts: object) =>
  ({ type: pageType(type), doc: { accounts } }) as unknown as Page;

it('shows accounts on every company, and on a record that is no company any more', () => {
  const accounts = { power: { v: { name: 'Electricity' }, t: '', by: '' } };
  expect(hasAccounts(pageWith('contacts.company', {}))).toBe(true);
  expect(hasAccounts(pageWith('contacts.person', accounts))).toBe(true);
  expect(hasAccounts(pageWith('contacts.person', {}))).toBe(false);
});
