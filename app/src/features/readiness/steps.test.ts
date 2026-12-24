import { pageType } from '@deedbox/registry';
import { readiness } from '@deedbox/registry/readiness.ts';
import { signal } from '@preact/signals';
import { expect, it } from 'vitest';
import type { ItemResult } from '../../score/compute.ts';
import type { Page } from '../../vault/model.ts';
import type { OpenVault } from '../../vault/open.ts';
import { gapsText, stepFor } from './steps.ts';

const page = (id: string, type: string, title = id, archived = false) =>
  ({ id, title, type: pageType(type), doc: { archived: { v: archived } } }) as unknown as Page;

const vault = (...pages: Page[]) =>
  ({
    model: { pages: signal(new Map(pages.map((one) => [one.id, one]))) },
  }) as unknown as OpenVault;

function result(id: string, gaps: Page[] = []): ItemResult {
  const item = readiness.areas.flatMap(({ items }) => items).find((one) => one.id === id);
  if (!item) throw new Error(`no item ${id}`);
  return { item, applies: true, done: 0, gaps };
}
const step = (id: string, gaps: Page[] = [], ...pages: Page[]) =>
  stepFor(vault(...gaps, ...pages), result(id, gaps));
const hrefs = (id: string, gaps: Page[] = [], ...pages: Page[]) => {
  const made = step(id, gaps, ...pages);
  return 'choices' in made ? made.choices.map(({ href }) => href) : made;
};

it('a missing record is made right away', () => {
  expect(step('will')).toEqual({
    kind: 'record',
    choices: [
      { id: 'legal.will', label: 'Will', href: '/c/legal?new=legal.will' },
      { id: 'legal.trust', label: 'Trust', href: '/c/legal?new=legal.trust' },
    ],
  });
});

it('a missing detail or reminder is on the first record that lacks it', () => {
  const gaps = [page('a', 'legal.will', 'Will of Ann'), page('b', 'legal.will')];
  expect(step('guardians', gaps)).toEqual({ kind: 'open', name: 'Will of Ann', href: '/p/a' });
  expect(step('renewal-reminder', [page('c', 'insurance.home', '')])).toMatchObject({
    name: 'an unnamed record',
  });
  expect(hrefs('guardians')).toEqual(['/c/legal?new=legal.will']);
});

it('a missing document of a person goes to that person, as one of several types', () => {
  expect(hrefs('identity-document', [page('ann', 'family.person')])).toEqual([
    '/add?page=ann&docType=family.passport',
    '/add?page=ann&docType=family.national-id',
    '/add?page=ann&docType=family.driving-licence',
    '/add?page=ann&docType=family.residence-permit',
  ]);
  expect(hrefs('identity-document')).toEqual(['/c/family?new=family.person']);
});

it('any other document goes to the only record it fits, and otherwise to the Inbox', () => {
  const house = page('house', 'insurance.home');
  expect(hrefs('policy-document', [], house)).toEqual([
    '/add?page=house&slot=policy&docType=insurance.policy',
    '/add?page=house&slot=policy&docType=insurance.declarations',
  ]);
  expect(hrefs('policy-document', [], house, page('car', 'insurance.vehicle'))).toEqual(['/add']);
  expect(hrefs('policy-document', [], page('old', 'insurance.home', 'Old', true))).toEqual([
    '/add',
  ]);
});

it('what nobody can see in the records is answered', () => {
  expect(step('two-step')).toEqual({ kind: 'confirm', question: 'two-step' });
});

it('names whom something is missing for, but not everybody', () => {
  const people = ['Ann', 'Bea', 'Cem', 'Dov', 'Eli'].map((name) =>
    page(name, 'family.person', name),
  );
  expect(gapsText(result('doctor'))).toBeNull();
  expect(gapsText(result('doctor', people.slice(0, 2)))).toBe('Still missing for Ann, Bea');
  expect(gapsText(result('doctor', people))).toBe('Still missing for Ann, Bea, Cem and 2 more');
});
