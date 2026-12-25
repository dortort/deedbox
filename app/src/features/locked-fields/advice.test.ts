import { expect, it } from 'vitest';
import { memoryVault } from '../../../test/memoryVault.ts';
import { createPage } from '../../vault/ops/pages.ts';
import { adviceOn, missingSigns, namesIn } from './advice.ts';

const names = ['rivers', 'clara'];

it.each([
  ['maple', 'It needs at least 10 more characters.'],
  ['maple under oak', null],
  ['maple under oa', 'It needs at least 1 more character.'],
  // An accent is one character, however the keyboard makes it.
  ['cafe\u0301 cafe\u0301 roof', 'It needs at least 1 more character.'],
  ['aaaaaaaaaaaaaaaaaa', 'It repeats itself, which makes it easy to guess. Use different words.'],
  ['heron heron heron', 'It repeats itself, which makes it easy to guess. Use different words.'],
  ['ababababcabababab', 'It repeats itself, which makes it easy to guess. Use different words.'],
  ['heron harbour roof heron', null],
])('advice on "%s"', (passphrase, advice) => {
  expect(adviceOn(passphrase, names)).toBe(advice);
});

it('warns of names of the household unless there are enough other words', () => {
  expect(adviceOn('Clara Rivers 1984', names)).toMatch(/name of your household/);
  expect(adviceOn('Clara under the old harbour roof', names)).toBeNull();
});

it('refuses only what is too short', () => {
  expect(missingSigns('maple under oa')).toBe(1);
  expect(missingSigns('aaaaaaaaaaaaaaa')).toBe(0);
});

it('knows the people of the household, but no short words', async () => {
  const v = await memoryVault();
  await createPage(v, { type: 'family.person', title: 'Jo Rivers' });
  await createPage(v, { type: 'insurance.home', title: 'Harbour policy' });
  expect(namesIn(v)).toEqual(['rivers']);
});
