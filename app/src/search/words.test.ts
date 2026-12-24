import { expect, it } from 'vitest';
import { words } from './words.ts';

it.each([
  ['Café Zürich', ['cafe', 'zurich']],
  ['Straße, Łódź & Tromsø', ['strasse', 'lodz', 'tromso']],
  ['Policy_2027 (final).pdf', ['policy', '2027', 'final', 'pdf']],
  ['+44 20', ['44', '20']],
  ['Ελλάδα 東京', ['ελλαδα', '東京']],
  [' - & ', []],
])('splits %j into words that compare without accents', (text, expected) => {
  expect(words(text)).toEqual(expected);
});
