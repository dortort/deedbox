import { expect, it } from 'vitest';
import { previewKind } from './kind.ts';

it.each([
  ['application/pdf', 'pdf'],
  ['image/jpeg', 'image'],
  ['Text/Plain; charset=utf-8', 'text'],
  ['text/csv', 'text'],
  ['image/svg+xml', null],
  ['text/html', null],
  ['image/heic', null],
  ['application/msword', null],
  ['toString', null],
  ['', null],
])('%s is shown as %s', (type, kind) => {
  expect(previewKind(type)).toBe(kind);
});
