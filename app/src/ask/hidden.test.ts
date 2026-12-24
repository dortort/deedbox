import { expect, it } from 'vitest';
import { hide, hideLong, hideNumbers } from './hidden.ts';

it('covers a value however it is spelt', () => {
  const secrets = ['533 380 006'];
  expect(hide('Passport 533380006, 533-380-006 or 533\n380 006.', secrets)).toBe(
    'Passport (hidden), (hidden) or (hidden).',
  );
  expect(hide('GB-1234-x and gb 1234 X', ['Gb1234X'])).toBe('(hidden) and (hidden)');
});

it('leaves longer numbers and words alone', () => {
  expect(hide('1533380006 and 5333800061', ['533380006'])).toBe('1533380006 and 5333800061');
  expect(hide('Hiding hid nothing', ['hid'])).toBe('Hiding hid nothing');
  expect(hide('Room 12, code 123.', ['12', '123'])).toBe('Room 12, code (hidden).');
});

it('takes a value literally', () => {
  expect(hide('a.b*c+1 aXbYc1', ['(a.b*c+1)'])).toBe('(hidden) aXbYc1');
  expect(hide('nothing', ['***', ''])).toBe('nothing');
});

it('covers bank account numbers and the coded lines of a passport', () => {
  const mrz =
    'P<UTOERIKSSON<<ANNA<MARIA<<<<<<<<<<<<<<<<<<<\nL898902C36UTO7408122F1204159ZE184226B<<<<<10';
  const text = hideNumbers(`Pay GB29 NWBK 6016 1331 9268 19 now.\n${mrz}\nEnd`);
  expect(text).toMatch(/^Pay \(hidden\) now\./);
  expect(text).not.toMatch(/L898902C3|6016/);
  expect(text).toMatch(/End$/);
});

it('hideLong covers what may be the number of a paper, but not a date', () => {
  expect(hideLong('Passport 533 380-006, from 2027-05-14, car of 2027')).toBe(
    'Passport (hidden), from 2027-05-14, car of 2027',
  );
});
