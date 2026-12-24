import { describe, expect, it } from 'vitest';
import { ACCEPTED_TYPES, findAll, MAX_FILE_BYTES, validate } from './validators.ts';

const PASSPORT = [
  'P<UTOERIKSSON<<ANNA<MARIA<<<<<<<<<<<<<<<<<<<',
  'L898902C36UTO7408122F1204159ZE184226B<<<<<10',
];

describe('validate', () => {
  it.each([
    ['iban', 'gb29 nwbk 6016 1331 9268 19', 'GB29NWBK60161331926819'],
    ['vin', '1m8gdm9axkp042788', '1M8GDM9AXKP042788'],
    ['swift', 'deut de ff', 'DEUTDEFF'],
    ['swift', 'DEUTDEFF500', 'DEUTDEFF500'],
    ['sortcode', '123456', '12-34-56'],
    ['sortcode', '12 34 56', '12-34-56'],
    ['mrz', PASSPORT.join('\r\n'), PASSPORT.join('\n')],
  ] as const)('%s: %s has the normal form %s', (kind, typed, normal) => {
    expect(validate(kind, typed)).toEqual({ ok: true, normal });
    expect(validate(kind, normal)).toEqual({ ok: true, normal });
  });

  it.each([
    ['iban', 'GB29 NWBK'],
    ['vin', '1M8GDM9AXKPO42788'],
    ['swift', 'DEUTDEF'],
    ['sortcode', '12345'],
    ['mrz', PASSPORT[0]],
  ] as const)('%s: %s does not fit', (kind, typed) => {
    expect(validate(kind, typed ?? '')).toEqual({ ok: false });
  });
});

describe('findAll', () => {
  it('finds dates, IBANs, VINs and passport lines with their place in the text', () => {
    const text = `Due 2027-03-31, pay GB29 NWBK 6016 1331 9268 19 for 1M8GDM9AXKP042788.\n${PASSPORT.join('\n')}\n`;
    const found = findAll(text);
    expect(found.map(({ kind, value }) => [kind, value])).toEqual([
      ['date', '2027-03-31'],
      ['iban', 'GB29NWBK60161331926819'],
      ['vin', '1M8GDM9AXKP042788'],
      ['mrz', PASSPORT.join('\n')],
    ]);
    expect(text.slice(found[0]?.start, found[0]?.end)).toBe('2027-03-31');
    expect(text.slice(found[1]?.start, found[1]?.end)).toBe('GB29 NWBK 6016 1331 9268 19');
  });

  it('finds nothing in plain words and numbers', () => {
    expect(findAll('INTERNATIONALISED 12345678901234567 on 2027-13-31')).toEqual([]);
  });
});

describe('accepted files', () => {
  it('takes documents and pictures, not archives, video, programs, SVG or HTML', () => {
    const extensions = ACCEPTED_TYPES.flatMap(({ ext }) => ext);
    expect(extensions).toEqual(expect.arrayContaining(['pdf', 'jpg', 'heic', 'docx', 'eml']));
    for (const refused of ['zip', 'mp4', 'exe', 'svg', 'html', 'js']) {
      expect(extensions).not.toContain(refused);
    }
    expect(new Set(extensions).size).toBe(extensions.length);
    expect(MAX_FILE_BYTES).toBe(5_368_709_120);
  });
});
