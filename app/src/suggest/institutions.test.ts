import { describe, expect, it } from 'vitest';
import { institutionIn, newCompany } from './institutions.ts';

const nameIn = (text: string) => institutionIn(text)?.institution.name;

describe('institutionIn', () => {
  it.each([
    ['Your policy with Aviva Insurance', 'Aviva'],
    ['ALLIANZ AUSTRALIA policy schedule', 'Allianz Australia'],
    ['Société  Générale\nRelevé', 'Société Générale'],
    ['SOCIETE GENERALE', 'Société Générale'],
    ['Lowe’s store card', "Lowe's"],
    ['billed by AT&T Mobility.', 'AT&T'],
  ])('finds the name in %o', (text, name) => {
    expect(nameIn(text)).toBe(name);
  });

  it.each(['eir', 'Avivas', 'my apple pie', 'A progressive tax', ''])(
    'finds none in %o',
    (text) => {
      expect(institutionIn(text)).toBeNull();
    },
  );

  it('takes the one named most often, where it is named first', () => {
    const text = 'Paid from Barclays. Aviva thanks you. Aviva';
    expect(institutionIn(text)).toMatchObject({
      institution: { name: 'Aviva' },
      start: 20,
      end: 25,
    });
  });
});

describe('newCompany', () => {
  it('starts a record with what the directory knows', () => {
    expect(newCompany('Barclays')).toEqual({
      type: 'contacts.company',
      title: 'Barclays',
      fields: {
        website: 'https://www.barclays.co.uk/',
        aliases: ['Barclays Bank', 'Barclaycard'],
        phone: '+44 345 734 5345',
      },
    });
    expect(newCompany('Harbour Mutual')).toBeNull();
  });
});
