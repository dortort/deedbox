import type { PageType } from '@deedbox/registry';
import { pageType } from '@deedbox/registry';
import { describe, expect, it } from 'vitest';
import type { FieldValue } from '../vault/formats.ts';
import type { Page } from '../vault/model.ts';
import { cardOf } from './card.ts';
import type { Card } from './card.ts';
import { parseCards } from './parse.ts';
import { writeCard } from './write.ts';

const BLANK: Card = {
  isCompany: false,
  name: '',
  aliases: [],
  company: '',
  jobTitle: '',
  phones: [],
  emails: [],
  websites: [],
  addresses: [],
  birthDate: '',
  birthday: '',
  notes: '',
};

const parse = (text: string) => parseCards(new TextEncoder().encode(text));
/** The only card in a file with these lines between BEGIN and END. */
function read(version: string, ...lines: string[]): Card {
  const text = ['BEGIN:VCARD', `VERSION:${version}`, ...lines, 'END:VCARD', ''].join('\r\n');
  const { cards, unreadable } = parse(text);
  expect([cards.length, unreadable]).toEqual([1, 0]);
  return { ...BLANK, ...cards[0] };
}

describe('versions', () => {
  it('reads 2.1, with bare types, a photo and quoted-printable text over several lines', () => {
    const card = read(
      '2.1',
      'N;CHARSET=UTF-8;ENCODING=QUOTED-PRINTABLE:M=C3=BCller;Zo=C3=AB;;Dr.;',
      'FN;CHARSET=UTF-8;QUOTED-PRINTABLE:Dr. Zo=C3=AB M=',
      '=C3=BCller',
      'ORG:Harbour Clinic;Cardiology',
      'TITLE:Cardiologist',
      'TEL;WORK;FAX:+44 20 7946 0999',
      'TEL;WORK;VOICE:+44 20 7946 0000',
      'TEL;PREF;CELL:+44 7700 900123',
      'EMAIL;INTERNET:zoe@CLINIC.example',
      'ADR;WORK;ENCODING=QUOTED-PRINTABLE:;;1 Quay=0D=0AFloor 2;Bristol;;BS1 5TY;United Kingdom',
      'BDAY:19790412',
      'PHOTO;JPEG;ENCODING=BASE64:/9j/4AAQSkZJRgABAQ==',
      ' AAAA:BBBB=',
      '',
      'NOTE;ENCODING=QUOTED-PRINTABLE:Ring first.=0D=0ATuesdays only.',
    );
    expect(card).toEqual({
      isCompany: false,
      name: 'Dr. Zoë Müller',
      aliases: [],
      company: 'Harbour Clinic',
      jobTitle: 'Cardiologist',
      phones: ['+44 7700 900123', '+44 20 7946 0000', '+44 20 7946 0999'],
      emails: ['zoe@clinic.example'],
      websites: [],
      addresses: [
        {
          lines: ['1 Quay', 'Floor 2'],
          city: 'Bristol',
          region: '',
          postcode: 'BS1 5TY',
          country: 'GB',
        },
      ],
      birthDate: '1979-04-12',
      birthday: '',
      notes: 'Ring first.\nTuesdays only.',
    });
  });

  it('reads 3.0, with folded lines, escapes and groups', () => {
    const card = read(
      '3.0',
      'N:Rivers;Alexandra;Jane;;',
      'FN:Alexandra Rivers',
      'NICKNAME:Alex,Lexi\\, the elder',
      'item1.EMAIL;type=INTERNET;type=HOME:alex@home.example',
      'item2.EMAIL;type=INTERNET;type=pref:alex@work.example',
      'item2.X-ABLabel:_$!<Work>!$_',
      'TEL;type="CELL,VOICE";type=pref:020 7946 0111',
      'URL:alex.example',
      'ADR;TYPE=HOME:;;12 Mill Lane\\nFlat 3;Leeds;West Yorkshire;LS1 4AP;Atlantis',
      'BDAY;VALUE=date:1984-02-29',
      'NOTE:Met at the school gate\\; two chil',
      ' dren.\\nLikes a \\\\ backslash',
      'PHOTO;ENCODING=b;TYPE=JPEG:/9j/4AAQ',
      ' SkZJRg==',
    );
    expect(card).toEqual({
      ...BLANK,
      name: 'Alexandra Rivers',
      aliases: ['Alex', 'Lexi, the elder'],
      phones: ['020 7946 0111'],
      emails: ['alex@work.example', 'alex@home.example'],
      websites: ['https://alex.example/'],
      addresses: [
        {
          lines: ['12 Mill Lane', 'Flat 3', 'Atlantis'],
          city: 'Leeds',
          region: 'West Yorkshire',
          postcode: 'LS1 4AP',
          country: '',
        },
      ],
      birthDate: '1984-02-29',
      notes: 'Met at the school gate; two children.\nLikes a \\ backslash',
    });
  });

  it('reads 4.0, with addresses as links, preferences and a kind', () => {
    const card = read(
      '4.0',
      'KIND:org',
      'FN:Kent Energy Ltd',
      'ORG:Kent Energy Ltd',
      'TEL;VALUE=uri;PREF=2:tel:+44-1622-555-0100;ext=7',
      'TEL;VALUE=uri;PREF=1;TYPE="voice,work":tel:+44-1622-555-0199',
      'EMAIL:mailto:help@kent.example',
      'ADR;LABEL="1 Pier: Road; Kent":;;1 Pier Road;Dover;;CT16 1AA;gb',
      'BDAY:--0412',
      'NOTE:One',
      'NOTE:Two',
    );
    expect(card).toEqual({
      ...BLANK,
      isCompany: true,
      name: 'Kent Energy Ltd',
      phones: ['+44-1622-555-0199', '+44-1622-555-0100'],
      emails: ['help@kent.example'],
      addresses: [
        { lines: ['1 Pier Road'], city: 'Dover', region: '', postcode: 'CT16 1AA', country: 'GB' },
      ],
      birthday: '04-12',
      notes: 'One\n\nTwo',
    });
  });
});

describe('names', () => {
  it.each([
    [['N:Rivers;Sam;J;Dr;PhD'], { name: 'Dr Sam J Rivers PhD' }],
    [['FN:', 'ORG:Aviva;Claims'], { name: 'Aviva', isCompany: true, company: '' }],
    [['FN:Aviva', 'X-ABShowAs:COMPANY', 'ORG:Aviva'], { name: 'Aviva', isCompany: true }],
    [['FN:Ann', 'ORG:Aviva'], { name: 'Ann', isCompany: false, company: 'Aviva' }],
    [['EMAIL:ann@example.com'], { name: 'ann@example.com' }],
    [['TEL:+1 555 0100'], { name: '+1 555 0100' }],
  ])('of %j', (lines, card) => expect(read('3.0', ...lines)).toMatchObject(card));
});

describe('what does not fit', () => {
  it('leaves out dates, addresses and links that are none', () => {
    const lines = [
      'FN:Ann',
      'BDAY:1984-02-31',
      'EMAIL:nobody',
      'ADR:;;;;;;',
      'URL:javascript:x',
      'JUNK',
    ];
    expect(read('3.0', ...lines)).toEqual({ ...BLANK, name: 'Ann' });
  });

  it('reads the date of a birth with a time', () => {
    expect(read('4.0', 'FN:Ann', 'BDAY:19531015T231000Z').birthDate).toBe('1953-10-15');
  });

  it.each([
    ['BDAY;X-APPLE-OMIT-YEAR=1604:1604-05-20', { birthDate: '', birthday: '05-20' }],
    ['BDAY;VALUE=date;X-APPLE-OMIT-YEAR=1604:1604-02-29', { birthDate: '', birthday: '02-29' }],
    ['BDAY;X-APPLE-OMIT-YEAR=1604:1984-05-20', { birthDate: '1984-05-20', birthday: '' }],
    ['BDAY:--05-20', { birthDate: '', birthday: '05-20' }],
    ['BDAY:--05-32', { birthDate: '', birthday: '' }],
  ])('takes no year that is not known from %s', (line, birth) => {
    expect(read('3.0', 'FN:Ann', line)).toMatchObject(birth);
  });

  it('reads a long text that hardly uses its encoding', () => {
    const long = 'x'.repeat(300_000);
    const { notes } = read('2.1', 'FN:Ann', `NOTE;ENCODING=QUOTED-PRINTABLE:${long}=21`);
    expect(notes).toBe(`${long}!`);
  });

  it('reads the rest of a file with damaged cards in it', () => {
    const { cards, unreadable } = parse(
      [
        'END:VCARD',
        'FN:Before any card',
        'BEGIN:VCARD',
        'FN:Cut off',
        'BEGIN:VCARD',
        'NOTE:Nobody',
        'END:VCARD',
        'begin:vcard',
        'fn;encoding=quoted-printable:Ends too early=',
        'end:vcard',
        'BEGIN:VCARD',
        'FN:Last',
        'TEL:1',
      ].join('\n'),
    );
    expect(cards.map(({ name }) => name)).toEqual(['Cut off', 'Ends too early=', 'Last']);
    expect(unreadable).toBe(1);
  });

  it('does not take the agent of a person for the person', () => {
    const card = read(
      '2.1',
      'FN:Ann',
      'AGENT:',
      'BEGIN:VCARD',
      'FN:Bob',
      'TEL:1',
      'END:VCARD',
      'TEL:2',
    );
    expect(card).toMatchObject({ name: 'Ann', phones: ['2'] });
  });

  it('finds nothing in a file of another kind', () => {
    expect(parse('Name,Phone\nAnn,1')).toEqual({ cards: [], unreadable: 0 });
  });
});

describe('character sets', () => {
  const card = (name: string) => `BEGIN:VCARD\r\nFN:${name}\r\nEND:VCARD\r\n`;

  it('of a whole file', () => {
    const latin = new Uint8Array(Buffer.from(card('Zoë'), 'latin1'));
    expect(parseCards(latin).cards[0]?.name).toBe('Zoë');
    const little = Buffer.from(`\uFEFF${card('Zoë')}`, 'utf16le');
    expect(parseCards(new Uint8Array(little)).cards[0]?.name).toBe('Zoë');
    expect(parseCards(new Uint8Array(little.swap16())).cards[0]?.name).toBe('Zoë');
    expect(parse(`\uFEFF${card('Zoë')}`).cards[0]?.name).toBe('Zoë');
  });

  it('of one property, also when nobody knows it', () => {
    const line = (set: string, name: string) =>
      read('2.1', `FN;CHARSET=${set};ENCODING=QUOTED-PRINTABLE:${name}`).name;
    expect(line('ISO-8859-1', 'Zo=EB')).toBe('Zoë');
    expect(line('Shift_JIS', '=8ER=93c')).toBe('山田');
    expect(line('X-OLD', 'Zo=EB')).toBe('Zoë');
  });
});

describe('writing', () => {
  const FULL: Card = {
    isCompany: false,
    name: 'Zoë Müller; "the elder"',
    aliases: ['Zo, or Zoe', 'ZM'],
    company: 'Harbour, Clinic',
    jobTitle: 'Cardiologist',
    phones: ['+44 20 7946 0000', '1'],
    emails: ['zoe@clinic.example'],
    websites: ['https://clinic.example/a;b,c'],
    addresses: [
      { lines: ['1 Quay', 'Floor 2'], city: 'Bristol', region: '', postcode: 'BS1', country: 'GB' },
    ],
    birthDate: '1979-04-12',
    birthday: '',
    notes: `Two\nlines, and ${'é😀'.repeat(60)}\\n`,
  };

  it('is read back as it was', () => {
    const company = { ...BLANK, isCompany: true, name: 'Kent Energy' };
    for (const card of [FULL, company, { ...BLANK, name: 'Cher' }]) {
      expect(parse(writeCard(card))).toEqual({ cards: [card], unreadable: 0 });
    }
  });

  it('has short lines that break between characters', () => {
    const lines = writeCard(FULL).split('\r\n');
    expect(Math.max(...lines.map((line) => Buffer.byteLength(line)))).toBeLessThanOrEqual(75);
    expect(lines.join('')).not.toContain('\uFFFD');
    expect(lines).toContain('N:elder";Zoë Müller\\; "the;;;');
    expect(lines.at(-1)).toBe('');
  });
});

describe('cardOf', () => {
  const page = (type: string, fields: Record<string, FieldValue>, notes: string | null) =>
    ({
      id: 'a',
      title: 'Zoë',
      type: pageType(type) as PageType,
      doc: {
        notes: { v: notes, t: '', by: '' },
        fields: Object.fromEntries(
          Object.entries(fields).map(([key, v]) => [key, { v, t: '1', by: 'ann' }]),
        ),
      },
    }) as unknown as Page;

  it('takes what others may know, and no document numbers', () => {
    const address = { lines: ['1 Quay'], city: '', region: '', postcode: '', country: '' };
    const card = cardOf(
      page(
        'family.person',
        {
          aliases: ['Zo'],
          phone: '1',
          email: 'zoe@clinic.example',
          address,
          birthDate: '1979-04-12',
          jobTitle: 'Cardiologist',
          passportNumber: '123456789',
        },
        'Note',
      ),
    );
    expect(card).toEqual({
      ...BLANK,
      name: 'Zoë',
      aliases: ['Zo'],
      phones: ['1'],
      emails: ['zoe@clinic.example'],
      addresses: [address],
      birthDate: '1979-04-12',
      jobTitle: 'Cardiologist',
      notes: 'Note',
    });
  });

  it('leaves out what is stored in a form that does not fit', () => {
    const address = {
      lines: ['1 Quay'],
      city: 'Hull',
      region: '',
      postcode: '',
      country: 'England',
    };
    const fields = { address, email: 'nobody', website: 'not a site', birthDate: 'May' };
    const card = cardOf(page('contacts.person', fields, null));
    const fitting = { lines: ['1 Quay'], city: 'Hull', region: '', postcode: '', country: '' };
    expect(card).toEqual({ ...BLANK, name: 'Zoë', addresses: [fitting] });
  });

  it('of a company, and of one with nothing in it', () => {
    expect(cardOf(page('contacts.company', { website: 'https://a.example/' }, null))).toEqual({
      ...BLANK,
      isCompany: true,
      name: 'Zoë',
      websites: ['https://a.example/'],
    });
  });
});
