import { expect, it } from 'vitest';
import { filesVault } from '../../vault/ops/files.testing.ts';
import { isAllowed, keyOf, placeOf, scanHref, targetOf } from './target.ts';

const NO = { canEdit: false };
const household = (role: 'owner' | 'partial' = 'owner') =>
  filesVault({
    role,
    pages: [
      { id: 'home', type: 'insurance.home', title: 'Home insurance' },
      { id: 'car', type: 'insurance.vehicle', title: 'Car', can: NO },
    ],
    files: [
      { id: 'policy', dest: { to: 'page', pageId: 'home' } },
      { id: 'card', dest: { to: 'page', pageId: 'car' }, can: NO },
      ...(role === 'owner' ? [{ id: 'waiting' }] : []),
    ],
  }).v;
const allowed = (v: ReturnType<typeof household>, query: string) =>
  isAllowed(v, targetOf(v, new URLSearchParams(query)));

it('scans go where files can be added', () => {
  const v = household();
  expect(allowed(v, '')).toBe(true);
  expect(allowed(v, 'page=home&slot=policy')).toBe(true);
  expect(allowed(v, 'page=car')).toBe(false);
  expect(allowed(v, 'page=unknown')).toBe(false);
  expect(allowed(household('partial'), '')).toBe(false);
  expect(allowed(household('partial'), 'page=home')).toBe(true);
});

it('a filed document can be replaced by those who can have it read again', () => {
  const v = household();
  expect(allowed(v, 'replace=policy')).toBe(true);
  expect(allowed(v, 'replace=waiting')).toBe(false);
  expect(allowed(v, 'replace=card')).toBe(false);
  expect(allowed(v, 'replace=unknown')).toBe(false);
  expect(allowed(household('partial'), 'replace=policy')).toBe(false);
});

it('without a connection a scan that is begun can go on', () => {
  const v = household();
  Object.assign(v.editable, { value: false });
  expect(allowed(v, 'replace=policy')).toBe(true);
  expect(allowed(v, 'replace=waiting')).toBe(false);
  expect(allowed(v, 'page=home')).toBe(true);
});

it('names the same place in one way', () => {
  const v = household();
  const key = (query: string) => keyOf(targetOf(v, new URLSearchParams(query)));
  expect(key('docType=insurance.policy&slot=policy&page=home')).toBe(
    'page=home&slot=policy&docType=insurance.policy',
  );
  expect(key('replace=policy&page=home')).toBe('replace=policy');
  expect(key('')).toBe('');
  expect(scanHref({ to: 'inbox' }, null)).toBe('/scan');
  expect(scanHref({ to: 'page', pageId: 'home' }, 'insurance.policy')).toBe(
    '/scan?page=home&docType=insurance.policy',
  );
  expect(placeOf(v, { to: 'inbox' })).toBe('the Inbox');
  expect(placeOf(v, { to: 'page', pageId: 'home' })).toBe('Home insurance');
});
