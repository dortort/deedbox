import { expect, it } from 'vitest';
import { canonicalJson } from './json.ts';

it.each([
  ['sorted keys', { b: 1, a: { d: 1, c: 2 } }, '{"a":{"c":2,"d":1},"b":1}'],
  [
    'UTF-16 order, not code point order',
    { '\u{1F600}': 1, '\uFB33': 2 },
    '{"\u{1F600}":1,"\uFB33":2}',
  ],
  ['digits as text', { 10: 1, 9: 2 }, '{"10":1,"9":2}'],
  ['undefined members dropped', { a: undefined, b: null }, '{"b":null}'],
  ['array order kept', [3, 1, [2, undefined]], '[3,1,[2,null]]'],
  [
    'numbers as JSON writes them',
    [1e21, 1.0, -0, 1e-7, 333333333.3333333],
    '[1e+21,1,0,1e-7,333333333.3333333]',
  ],
  ['escapes', '\u20ac$\u000f\n"\\/', '"\u20ac$\\u000f\\n\\"\\\\/"'],
  ['scalars', [true, false, null], '[true,false,null]'],
  ['nothing', undefined, 'null'],
])('%s', (_name, value, expected) => {
  expect(canonicalJson(value)).toBe(expected);
});
