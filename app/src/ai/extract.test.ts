import { expect, it } from 'vitest';
import type { DocText } from '../pipeline/types.ts';
import { findQuote } from './extract.ts';

const pages: DocText['pages'] = [
  'Policy number\n AB-12 34',
  'Renewal date\t1 May 2027',
  'P<GBRLEE',
].map((text, i) => ({ n: i + 1, text, from: 'text' }));

it.each([
  ['as written', 'Renewal date\t1 May 2027', 2, 2],
  ['in other white space and case', 'renewal  DATE 1 may\n2027', 2, 2],
  ['with a break within a word', 'Pol icy number', 1, 1],
  ['with compatible letters', 'ＡＢ-12 34', 1, 1],
  ['with a sign that was replaced for the model', 'P‹GBRLEE', 3, 3],
  ['on another page than was said', 'AB-12 34', 2, 1],
  ['on a page that does not exist', 'AB-12 34', 9, 1],
  ['that nobody wrote', 'Renewal date 2 May 2027', 2, null],
  ['of nothing', ' \n', 1, null],
])('finds a quote %s', (_, quote, page, expected) => {
  expect(findQuote(pages, quote, page)).toBe(expected);
});
