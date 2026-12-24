import { categoryOf, pageType } from '@deedbox/registry';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { DocText } from '../pipeline/types.ts';
import type { FieldValue, PageDoc, Register } from '../vault/formats.ts';
import type { Page } from '../vault/model.ts';
import type { OpenVault } from '../vault/open.ts';
import type { Connection } from '../vault/ops/connections.ts';
import { embedder, modelState } from './embed.ts';
import { sharedWords } from './embed.testing.ts';
import { suggestLocal } from './local.ts';
import { slotFor } from './records.ts';

const register = <T>(v: T | null, extra: Partial<Register<T>> = {}): Register<T> => ({
  v,
  t: '2027-01-01T00:00:00.000Z',
  by: 'ann',
  ...extra,
});

interface Sketch {
  id: string;
  type: string;
  title: string;
  fields?: Record<string, FieldValue>;
  archived?: true;
  more?: Partial<PageDoc>;
}

function pageOf({ id, type, title, fields = {}, archived, more }: Sketch): Page {
  const doc = {
    title: register(title),
    notes: register(null),
    archived: register(archived ?? null),
    fields: Object.fromEntries(Object.entries(fields).map(([key, v]) => [key, register(v)])),
    accounts: {},
    accountNumbers: {},
    connections: {},
    ...more,
  };
  const category = categoryOf(type)?.id ?? '';
  return { id, title, category, type: pageType(type) ?? null, doc } as unknown as Page;
}

function vault(...pages: Sketch[]): OpenVault {
  const all = new Map(pages.map(pageOf).map((page) => [page.id, page]));
  const clock = { now: () => Date.UTC(2027, 3, 1) };
  return { model: { pages: { peek: () => all } }, app: { clock } } as unknown as OpenVault;
}

const document = (...texts: string[]): DocText => ({
  pages: texts.map((text, i) => ({ n: i + 1, text, from: 'text' as const })),
  truncated: false,
});

const suggest = (v: OpenVault, ...texts: string[]) =>
  suggestLocal(v, document(...texts), 'scan.pdf');

const valuesOf = ({ fields }: Awaited<ReturnType<typeof suggest>>) =>
  Object.fromEntries(fields.map(({ key, value }) => [key, value]));

beforeEach(() => {
  embedder.value = sharedWords();
});
afterEach(() => {
  embedder.value = null;
  vi.restoreAllMocks();
});

const RENEWAL = `Harbour Mutual
Renewal notice
Your home insurance policy HM-4471 902 is due for renewal.
Policyholder: Anna Eriksson
Period of insurance: 1 May 2027 to 30 April 2028`;

const HOME: Sketch = {
  id: 'home',
  type: 'insurance.home',
  title: 'Harbour Mutual home',
  fields: { insurer: 'Harbour Mutual', policyNumber: 'HM4471902' },
};
const ANNA: Sketch = { id: 'anna', type: 'family.person', title: 'Anna Eriksson' };

describe('the type', () => {
  it('comes from a phrase that settles it, whatever else the text is like', async () => {
    const { docType, types } = await suggest(vault(), RENEWAL);
    expect(docType).toBe('insurance.renewal');
    expect(types).toHaveLength(1);
  });

  it('is asked for with three choices when two are close', async () => {
    const { types } = await suggest(vault(), 'premium due\nclaim form');
    expect(types).toHaveLength(3);
    const [first, second] = types;
    expect((first?.score ?? 0) - (second?.score ?? 0)).toBeLessThan(0.1);
    expect([first?.id, second?.id].toSorted()).toEqual(['insurance.bill', 'insurance.claim']);
  });

  it('weighs a heading more than a mention further down', async () => {
    const mention = `Statement of account\n${'The balance is below. '.repeat(20)}\nrenewal notice`;
    const { docType } = await suggest(vault(), `Bank statement\n${mention}`);
    expect(docType).toBe('finance.statement');
  });

  it('is nothing for a text that no type fits', async () => {
    const nothing = await suggest(vault(HOME, ANNA), 'qwerty uiop');
    expect(nothing).toMatchObject({
      docType: null,
      types: [],
      pageId: null,
      pages: [],
      fields: [],
    });
  });

  it('also comes from the name of the file', async () => {
    const { docType } = await suggestLocal(vault(), document(''), 'Birth_certificate.jpg');
    expect(docType).toBe('family.birth-certificate');
  });

  it('compares words until the model has loaded', async () => {
    embedder.value = null;
    const warn = vi.spyOn(console, 'warn').mockReturnValue();
    const { docType, pageType: record } = await suggest(vault(), RENEWAL);
    expect([docType, record]).toEqual(['insurance.renewal', 'insurance.home']);
    // There is no worker here.
    await vi.waitFor(() => expect(modelState.value.status).toBe('failed'));
    expect(warn).toHaveBeenCalled();
  });
});

describe('the record', () => {
  it('is the one whose number is printed, even when another is more alike', async () => {
    const alike: Sketch = {
      id: 'alike',
      type: 'insurance.home',
      title: 'Harbour Mutual renewal notice home insurance policy period',
      fields: { insurer: 'Harbour Mutual', policyholder: 'Anna Eriksson' },
    };
    const v = vault(alike, { ...HOME, title: 'Old flat', fields: { policyNumber: 'hm 4471-902' } });
    const { pageId, pages } = await suggest(v, RENEWAL);
    expect(pageId).toBe('home');
    expect(pages[0]).toEqual({ id: 'home', score: 1 });
  });

  it.each([
    [
      'VIN',
      'property.vehicle',
      { vin: '1M8GDM9AXKP042788' },
      'Vehicle registration certificate\n1M8GDM9AXKP042788',
    ],
    [
      'IBAN',
      'finance.checking',
      { iban: 'GB29NWBK60161331926819' },
      'Bank statement\nGB29 NWBK 6016 1331 9268 19',
    ],
    [
      'passport number',
      'family.person',
      { passportNumber: 'L898902C3' },
      'Birth certificate, passport L898902C3',
    ],
    [
      'street',
      'property.real-estate',
      { address: { lines: ['12 Mill Lane'], city: '', region: '', postcode: '', country: '' } },
      'Electricity bill\n12 Mill Lane, Bristol',
    ],
    ['tax year', 'taxes.year', { year: 2026 }, 'Self assessment tax return 2026'],
  ])('is found by its %s', async (_, type, fields, text) => {
    const other = { id: 'other', type, title: 'Another' };
    const { pageId } = await suggest(
      vault(other, { id: 'this', type, title: 'This', fields }),
      text,
    );
    expect(pageId).toBe('this');
  });

  it('is a person by name or alias, in any order', async () => {
    const sam = {
      id: 'sam',
      type: 'family.person',
      title: 'Sam Eriksson',
      fields: { aliases: ['Samuel J Eriksson'] },
    };
    const v = vault(ANNA, sam);
    expect((await suggest(v, 'Birth certificate\nERIKSSON, Anna')).pageId).toBe('anna');
    expect((await suggest(v, 'Birth certificate\nSamuel J. Eriksson')).pageId).toBe('sam');
    // Half a name is somebody else as often as not.
    expect((await suggest(v, 'Birth certificate\nAnna Smith')).pageId).toBeNull();
  });

  it('is left to the person when two fit', async () => {
    const sam = { id: 'sam', type: 'family.person', title: 'Sam Eriksson' };
    const { pageId, pages } = await suggest(
      vault(ANNA, sam),
      'Birth certificate\nSam Eriksson\nMother: Anna Eriksson',
    );
    expect(pageId).toBeNull();
    expect(pages.map(({ id }) => id).toSorted()).toEqual(['anna', 'sam']);
  });

  it('is the policy with the same insurer when no number is printed', async () => {
    const renters = {
      id: 'rent',
      type: 'insurance.travel',
      title: 'Trip',
      fields: { insurer: 'Aviva' },
    };
    const { pageId } = await suggest(vault(renters, HOME), RENEWAL.replace('HM-4471 902', ''));
    expect(pageId).toBe('home');
  });

  it('is never one in the archive', async () => {
    const { pages } = await suggest(vault({ ...HOME, archived: true }), RENEWAL);
    expect(pages).toEqual([]);
  });

  it('ignores numbers that are too short to mean anything', async () => {
    const short = { id: 'p', type: 'insurance.home', title: 'x', fields: { policyNumber: '4471' } };
    expect((await suggest(vault(short), RENEWAL)).pageId).toBeNull();
  });
});

describe('a renewal', () => {
  it('has the policy document as its slot, and other documents have none', () => {
    expect(slotFor('insurance.home', 'insurance.renewal')).toBe('policy');
    expect(slotFor('insurance.home', 'insurance.claim')).toBeNull();
    expect(slotFor('family.person', 'insurance.renewal')).toBeNull();
    expect(slotFor('unknown.type', 'insurance.renewal')).toBeNull();
  });

  it('brings dates, a reminder with its rule, a title and the people it names', async () => {
    const found = await suggest(vault(HOME, ANNA), RENEWAL);
    expect(valuesOf(found)).toEqual({ startDate: '2027-05-01', renewalDate: '2028-04-30' });
    expect(found.reminders).toEqual([
      { ruleId: 'renewal', title: 'Policy renewal', due: '2028-04-30' },
    ]);
    expect(found.title).toBe('Renewal notice, Harbour Mutual, 2027');
    expect(found.connections).toEqual(['anna']);
  });

  it('prefers the date that has the name of the field', async () => {
    const found = await suggest(vault(HOME), `${RENEWAL}\nRenewal date: 1 May 2028`);
    expect(valuesOf(found)).toEqual({ startDate: '2027-05-01', renewalDate: '2028-05-01' });
    expect(found.reminders).toMatchObject([{ ruleId: 'renewal', due: '2028-05-01' }]);
  });

  it('does not connect again what is connected or was disconnected', async () => {
    const home = {
      ...HOME,
      more: { connections: { anna: register<Connection>(null, { del: true }) } },
    };
    expect((await suggest(vault(home, ANNA), RENEWAL)).connections).toEqual([]);
  });
});

describe('the fields', () => {
  it('of a passport come from its two lines', async () => {
    const lines = [
      'P<UTOERIKSSON<<ANNA<MARIA<<<<<<<<<<<<<<<<<<<',
      'L898902C36UTO7408122F1204159ZE184226B<<<<<10',
    ].join('\n');
    const found = await suggest(
      vault({ ...ANNA, title: 'Anna Maria Eriksson' }),
      'PASSPORT',
      lines,
    );
    expect(found).toMatchObject({ docType: 'family.passport', pageId: 'anna' });
    expect(valuesOf(found)).toEqual({
      legalName: 'Anna Maria Eriksson',
      birthDate: '1974-08-12',
      passportNumber: 'L898902C3',
      passportExpires: '2012-04-15',
    });
    expect(found.fields.find(({ key }) => key === 'passportNumber')).toMatchObject({
      sensitive: true,
      from: 'validator',
      page: 2,
      quote: lines.replace('\n', ' '),
    });
    const others = found.fields.filter(({ sensitive }) => !sensitive);
    // Both lines were their quote, and only the number itself is masked.
    expect(others.map(({ page, quote }) => [page, quote])).toEqual([
      [2, null],
      [2, null],
      [2, null],
    ]);
  });

  it('take a date by the label before it, with the words as the quote', async () => {
    const { fields } = await suggest(
      vault(),
      'Driving licence',
      'Date of birth: 12.08.1974\nExpiry date\n03/04/2031',
    );
    expect(fields).toEqual([
      expect.objectContaining({ key: 'birthDate', value: '1974-08-12', page: 2 }),
      {
        key: 'drivingLicenceExpires',
        value: '2031-04-03',
        from: 'validator',
        page: 2,
        quote: 'Expiry date 03/04/2031',
        warning: 'ambiguous-date',
      },
    ]);
  });

  it('leave out a date without a label, or under a row of labels', async () => {
    const { fields } = await suggest(
      vault(),
      'Insurance policy\n4 March 2027\nStart date   Renewal date\n1 May 2027   30 April 2028',
    );
    expect(fields).toEqual([]);
  });

  it('have the insurer by the name that the household uses, and the VIN with its warning', async () => {
    const text = 'Aviva Insurance\nCar insurance policy\nVehicle 1M8GDM9A1KP042788';
    const company = { id: 'c', type: 'contacts.company', title: 'Aviva Life' };
    const found = await suggest(vault(company), text);
    expect(found.pageType).toBe('insurance.vehicle');
    expect(found.fields).toEqual([
      expect.objectContaining({ key: 'vin', warning: 'check-digit' }),
      expect.objectContaining({ key: 'insurer', value: 'Aviva Life', quote: 'Aviva Insurance' }),
    ]);
    expect(found.institution).toBeNull();
    expect(found.connections).toEqual([]);
  });
});
