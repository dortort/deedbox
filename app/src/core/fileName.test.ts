import { expect, it } from 'vitest';
import { safeFileName } from './fileName.ts';

it.each([
  ['Policy 2027.pdf', 'Policy 2027.pdf'],
  ['../x.pdf', '.. x.pdf'],
  ['/etc/x', 'etc x'],
  ['..\\..\\x.exe', '.. .. x.exe'],
  ['Invoice 3/2027.pdf', 'Invoice 3 2027.pdf'],
  ['a\n"b"|c.pdf', 'a  b  c.pdf'],
  ['..', 'file'],
  [' ../.. ', 'file'],
  ['', 'file'],
])('%j becomes %j', (text, name) => {
  expect(safeFileName(text, 'file')).toBe(name);
});
