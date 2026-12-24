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

describe('check digits', () => {
  it.each([
    'DE89 3704 0044 0532 0130 00',
    'FR14 2004 1010 0505 0001 3M02 606',
    'NO93 8601 1117 947',
    'MT84 MALT 0110 0001 2345 MTLC AST0 01S',
    'CH93 0076 2011 6238 5295 7',
  ])('takes the IBAN %s', (typed) => {
    expect(validate('iban', typed)).toEqual({ ok: true, normal: typed.replaceAll(' ', '') });
  });

  it.each([
    ['one digit changed', 'DE89370400440532013001'],
    ['two digits swapped', 'DE89370400440532010300'],
    // Its check digits are right, but no German IBAN is this long.
    ['the length of another country', 'DE97370400440532013'],
  ])('refuses an IBAN with %s', (_, typed) => {
    expect(validate('iban', typed)).toEqual({ ok: false });
  });

  it('warns of a VIN whose check digit is wrong, because only North America prescribes one', () => {
    for (const good of ['1M8GDM9AXKP042788', '11111111111111111', '5GZCZ43D13S812715']) {
      expect(validate('vin', good)).toEqual({ ok: true, normal: good });
    }
    for (const other of ['1M8GDM9A1KP042788', 'WVWZZZ1JZXW000001']) {
      expect(validate('vin', other)).toEqual({ ok: true, normal: other, warning: 'check-digit' });
    }
  });

  it('refuses a SWIFT code of a country that does not exist', () => {
    expect(validate('swift', 'DEUTZZFF')).toEqual({ ok: false });
    expect(validate('swift', 'PASSPORT')).toEqual({ ok: false });
  });
});

describe('passport lines', () => {
  const [names = '', numbers = ''] = PASSPORT;
  const good = { ok: true, normal: PASSPORT.join('\n') };

  it.each([
    ['as one line', names + numbers],
    [
      'with spaces',
      `P< UTO ERIKSSON<<ANNA<MARIA<<<<<<<<<<<<<<<<<<<\n L898902C3 6UTO${numbers.slice(13)}`,
    ],
    [
      'with letters among the digits',
      [names, 'L898902C36UTO74O8I22F12O4IS9ZE184226B<<<<<IO'].join('\n'),
    ],
    [
      'with digits among the letters',
      [names.replace('UTO', 'UT0').replace('MARIA', 'MAR1A'), numbers.replace('6UTO', '6UT0')].join(
        '\n',
      ),
    ],
    ['with quotation marks for fillers', [names.replaceAll('<<', '«'), numbers].join('\n')],
    ['with fillers left out', [names.slice(0, -4), numbers.replace('<<<<<', '<<<')].join('\n')],
    ['with fillers added', [`${names}<<`, numbers.replace('<<<<<', '<<<<<<')].join('\n')],
  ])('are read %s', (_, typed) => {
    expect(validate('mrz', typed)).toEqual(good);
  });

  it('may leave the personal number empty', () => {
    const line = 'L898902C36UTO7408122F1204159<<<<<<<<<<<<<<<8';
    expect(validate('mrz', `${names}\n${line}`)).toMatchObject({ ok: true });
    expect(validate('mrz', `${names}\n${line.slice(0, -1)}7`)).toEqual({ ok: false });
  });

  it.each([
    ['number', 0, 'M'],
    ['date of birth', 14, '5'],
    ['date of expiry', 22, '3'],
    ['personal number', 28, 'Y'],
    ['last digit', 43, '1'],
  ])('are refused when the %s was changed', (_, at, char) => {
    const line = numbers.slice(0, at) + char + numbers.slice(at + 1);
    expect(validate('mrz', `${names}\n${line}`)).toEqual({ ok: false });
  });

  it('are refused when characters are missing', () => {
    expect(validate('mrz', `${names}\n${numbers.slice(1)}`)).toEqual({ ok: false });
    expect(validate('mrz', `${names.replace('P<', 'I<')}\n${numbers}`)).toEqual({ ok: false });
  });
});

describe('dates in a text', () => {
  it.each([
    ['2027-03-31', '2027-03-31'],
    ['2027/03/31', '2027-03-31'],
    ['31 March 2027', '2027-03-31'],
    ['31st of March, 2027', '2027-03-31'],
    ['31-MAR-2027', '2027-03-31'],
    ['March 31, 2027', '2027-03-31'],
    ['Sept. 1st, 2027', '2027-09-01'],
    ['1 May 2027', '2027-05-01'],
    ['31/03/2027', '2027-03-31'],
    ['3/31/2027', '2027-03-31'],
    ['01.02.2027', '2027-02-01'],
    ['05/05/2027', '2027-05-05'],
  ])('%s is %s', (typed, value) => {
    const text = `Valid until ${typed}. Thank you.`;
    const end = 12 + typed.length;
    expect(findAll(text)).toEqual([{ kind: 'date', value, start: 12, end }]);
  });

  it('warns when day and month could be either way round', () => {
    expect(findAll('Expires 02/03/2027')).toEqual([
      { kind: 'date', value: '2027-03-02', start: 8, end: 18, warning: 'ambiguous-date' },
    ]);
  });

  it('reads such a date like the others in the same text, and still warns', () => {
    const [first, second] = findAll('From 02/03/2027 to 02/28/2028');
    expect(first).toMatchObject({ value: '2027-02-03', warning: 'ambiguous-date' });
    expect(second).toMatchObject({ value: '2028-02-28' });
    expect(second).not.toHaveProperty('warning');
    expect(findAll('02/03/2027, 13/03/2027, 03/13/2027')[0]?.value).toBe('2027-03-02');
  });

  it.each([
    '31/02/2027',
    '2027-02-30',
    '30 February 2027',
    '13/13/2027',
    '10/11/5000',
    'version 1.2.3.2027',
    'phone 31-03-20271',
    'marching 31 2027',
  ])('%s is none', (text) => {
    expect(findAll(text)).toEqual([]);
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

  it('ends an IBAN where its country says, whatever follows', () => {
    const text = 'IBAN LT12 1000 0111 0100 1000 BANK VILNIUS, or DE89370400440532013000 GB82WEST';
    expect(findAll(text).map(({ value, start, end }) => [value, text.slice(start, end)])).toEqual([
      ['LT121000011101001000', 'LT12 1000 0111 0100 1000'],
      ['DE89370400440532013000', 'DE89370400440532013000'],
    ]);
  });

  it('takes a SWIFT code and a sort code only where the text calls them so', () => {
    const text = 'BIC: DEUTDEFF500 Sort code 12-34-56\nTRANSFER 65-43-21';
    expect(findAll(text).map(({ kind, value }) => [kind, value])).toEqual([
      ['swift', 'DEUTDEFF500'],
      ['sortcode', '12-34-56'],
    ]);
  });

  it('passes on the warning of a VIN', () => {
    expect(findAll('VIN WVWZZZ1JZXW000001')).toEqual([
      { kind: 'vin', value: 'WVWZZZ1JZXW000001', start: 4, end: 21, warning: 'check-digit' },
    ]);
  });

  it('finds passport lines between others, with what recognition did to them', () => {
    const lines = [
      'P<UTOERIKSSON<<ANNA<MARIA<<<<<<<<<<<<<<<<',
      'L898902C36UTO74O8122F12O4159ZE184226B<<<<<10',
    ];
    const text = `PASSPORT\n  ${lines.join('\n')}\nend`;
    const [passport, ...others] = findAll(text);
    expect(passport).toMatchObject({ kind: 'mrz', value: PASSPORT.join('\n'), start: 11 });
    expect(text.slice(passport?.start, passport?.end)).toBe(lines.join('\n'));
    expect(others).toEqual([]);
  });

  it('finds nothing in plain words and numbers', () => {
    expect(findAll('INTERNATIONALISED 12345678901234567 on 2027-13-31')).toEqual([]);
  });
});

describe('accepted files', () => {
  it('takes documents and pictures, not archives, video, programs, SVG or HTML', () => {
    const extensions = ACCEPTED_TYPES.flatMap(({ ext }) => ext);
    expect(extensions).toEqual(
      expect.arrayContaining(['pdf', 'jpg', 'heic', 'docx', 'xlsx', 'csv', 'eml', 'pages']),
    );
    for (const refused of [
      'zip',
      'rar',
      '7z',
      'tar',
      'gz',
      'mp4',
      'mov',
      'exe',
      'msi',
      'dmg',
      'apk',
      'sh',
      'bat',
      'docm',
      'svg',
      'html',
      'htm',
      'xhtml',
      'js',
    ]) {
      expect(extensions).not.toContain(refused);
    }
    expect(new Set(extensions).size).toBe(extensions.length);
    expect(MAX_FILE_BYTES).toBe(5_368_709_120);
  });
});
