import { h } from 'preact';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { page, userEvent } from 'vitest/browser';
import { mount } from '../../test/ui.tsx';
import type { RouteDef } from '../feature.ts';
import { Link, navigate, route, startRouter } from './router.ts';

const load = async () => ({ default: () => null });
const defs: RouteDef[] = ['/', '/add', '/p/:pageId'].map((path) => ({
  path,
  title: () => path,
  load,
}));

let stop = () => {};
beforeEach(() => {
  history.replaceState(null, '', '#/');
  stop = startRouter(defs);
});
afterEach(() => stop());

it('starts at the address of the page', () => {
  stop();
  history.replaceState(null, '', '#/p/42?tab=files&q=a?b');
  stop = startRouter(defs);
  expect(route.value).toMatchObject({ path: '/p/42', params: { pageId: '42' } });
  expect(route.value.query.get('tab')).toBe('files');
  expect(route.value.query.get('q')).toBe('a?b');
});

it('carries the query contract of /add', () => {
  navigate('/add?page=1&slot=policy&docType=insurance.policy');
  expect(route.value.def?.path).toBe('/add');
  expect(Object.fromEntries(route.value.query)).toEqual({
    page: '1',
    slot: 'policy',
    docType: 'insurance.policy',
  });
});

it('follows links, back and forward, and knows an address nobody has', async () => {
  mount(h(Link, { href: '/p/7', class: 'x', 'aria-current': 'page', children: 'Seven' }));
  await userEvent.click(page.getByRole('link', { name: 'Seven' }));
  await expect.poll(() => route.value.path).toBe('/p/7');
  navigate('/nowhere');
  expect(route.value).toMatchObject({ path: '/nowhere', def: null });
  history.back();
  await expect.poll(() => route.value.path).toBe('/p/7');
  history.back();
  await expect.poll(() => route.value.path).toBe('/');
});

it('replace leaves no entry behind, and the same address adds none', () => {
  const before = history.length;
  navigate('/add', { replace: true });
  navigate('/add');
  expect(route.value.path).toBe('/add');
  expect(history.length).toBe(before);
});
