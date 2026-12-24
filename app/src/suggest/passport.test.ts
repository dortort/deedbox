import { expect, it } from 'vitest';
import { passportFields } from './passport.ts';

const NOW = Date.UTC(2027, 0, 1);
const lines = (country: string, names: string, born: string) =>
  [
    `P<${country}${names}`.padEnd(44, '<'),
    `C01X00T478${country}${born}2F3104155<<<<<<<<<<<<<<04`,
  ].join('\n');

it.each([
  ['D<<', 'DE'],
  ['GBR', 'GB'],
  ['GBN', 'GB'],
  ['CHE', 'CH'],
  ['UTO', null],
])('writes the country %s as %s', (three, two) => {
  const read = passportFields(lines(three, 'NG<<KIM', '640812'), NOW);
  expect(read).toMatchObject({
    nationality: two,
    passportCountry: two,
    passportExpires: '2031-04-15',
  });
});

it('puts given names first, and births before today', () => {
  expect(passportFields(lines('GBR', 'VAN<DIJK<<ANNA<MARIA', '270812'), NOW)).toMatchObject({
    legalName: 'Anna Maria Van Dijk',
    birthDate: '2027-08-12',
  });
  expect(passportFields(lines('GBR', 'MADONNA', '280812'), NOW)).toMatchObject({
    legalName: 'Madonna',
    birthDate: '1928-08-12',
  });
});
