import { Ajv2020 } from 'ajv/dist/2020.js';
import { describe, expect, it } from 'vitest';
import { COUNTRIES } from './countries.ts';
import { categoryOf, docType, pageType, registry } from './index.ts';
import schema from './schema.json' with { type: 'json' };

const validateCategory = new Ajv2020({ allErrors: true, strictTypes: false }).compile(schema);
const { categories } = registry;
const types = categories.flatMap((category) => category.types);
const documents = categories.flatMap((category) => category.documents);

function duplicates(values: string[]): string[] {
  return values.filter((value, i) => values.indexOf(value) !== i);
}

describe('registry', () => {
  it('has the fixed categories, in order', () => {
    expect(categories.map(({ id }) => id)).toEqual([
      'family',
      'finance',
      'insurance',
      'property',
      'legal',
      'taxes',
      'employment',
      'business',
      'passwords',
      'contacts',
      'resources',
    ]);
    expect(duplicates(categories.map(({ folder }) => folder))).toEqual([]);
    expect(duplicates(categories.map(({ order }) => String(order)))).toEqual([]);
  });

  it('knows every type by its ID', () => {
    expect(duplicates([...types, ...documents].map(({ id }) => id))).toEqual([]);
    for (const type of types) expect(pageType(type.id)).toBe(type);
    for (const type of documents) expect(docType(type.id)).toBe(type);
    expect(pageType('family.none')).toBeUndefined();
    expect(docType('family.none')).toBeUndefined();
  });

  it('finds the category of a type, also of one that is newer than the build', () => {
    expect(categoryOf('insurance.vehicle')?.id).toBe('insurance');
    expect(categoryOf('insurance.spaceship')?.id).toBe('insurance');
    expect(categoryOf('health.record')).toBeUndefined();
  });

  it('gives a contact and a family person the same field keys, so converting loses nothing', () => {
    const family = pageType('family.person')?.fields ?? [];
    const shared = (pageType('contacts.person')?.fields ?? []).filter(
      ({ key }) => key !== 'website',
    );
    expect(shared.length).toBeGreaterThan(5);
    for (const { key, kind } of shared)
      expect(family).toContainEqual(expect.objectContaining({ key, kind }));
  });

  it('treats a field the same in every type, so a change of type uncovers nothing', () => {
    const isSensitive = new Map<string, boolean>();
    const mixed = types.flatMap(({ id, fields, account = [] }) =>
      [...fields, ...account].flatMap(({ key, sensitive = false }) => {
        const known = isSensitive.get(key) ?? sensitive;
        isSensitive.set(key, known);
        return known === sensitive ? [] : [`${id}.${key}`];
      }),
    );
    expect(mixed).toEqual([]);
  });

  it('has twelve kinds of insurance, each with a slot for the policy and an end or renewal date', () => {
    const insurance = types.filter(({ id }) => id.startsWith('insurance.'));
    expect(insurance).toHaveLength(12);
    for (const { slots, reminders, identifiers } of insurance) {
      expect(slots?.map(({ id }) => id)).toEqual(['policy']);
      expect(slots?.[0]?.accepts).toContain('insurance.renewal');
      expect(reminders).toHaveLength(1);
      expect(identifiers).toEqual(['policyNumber']);
    }
  });
});

describe('what a household can record', () => {
  const idsIn = (category: string) =>
    types.flatMap(({ id }) =>
      id.startsWith(`${category}.`) ? [id.slice(category.length + 1)] : [],
    );

  it.each([
    ['family', ['person', 'pet', 'marriage']],
    [
      'finance',
      [
        'checking',
        'savings',
        'money-market',
        'brokerage',
        'crypto',
        'retirement',
        'asset-account',
        'other-asset',
        'credit-card',
        'mortgage',
        'auto-loan',
        'student-loan',
      ],
    ],
    ['property', ['real-estate', 'vehicle', 'valuable', 'domain']],
    ['legal', ['will', 'trust', 'power-of-attorney', 'health-directive', 'agreement']],
    ['taxes', ['year']],
    ['employment', ['employer']],
    ['business', ['company']],
    ['passwords', ['code', 'pin', 'access', 'login']],
    ['contacts', ['person', 'company']],
    ['resources', ['letter', 'instructions', 'funeral-wishes', 'eulogy']],
  ])('%s has %j', (category, expected) => {
    expect(idsIn(category)).toEqual(expected);
  });

  it.each([
    ['family.person', 'aliases', 'list'],
    ['family.pet', 'aliases', 'list'],
    ['business.company', 'owners', 'shares'],
    ['business.company', 'taxId', 'text'],
    ['passwords.code', 'owner', 'text'],
    ['passwords.pin', 'owner', 'text'],
    ['passwords.access', 'owner', 'text'],
    ['resources.letter', 'recipients', 'list'],
    ['resources.instructions', 'recipients', 'list'],
  ])('%s has a field %s of the kind %s', (type, key, kind) => {
    expect(pageType(type)?.fields).toContainEqual(expect.objectContaining({ key, kind }));
  });

  it('offers folders for the life records of people and pets', () => {
    expect(pageType('family.person')?.folders).toContain('Life records');
    expect(pageType('family.pet')?.folders).toContain('Health');
  });

  it('reads service accounts only for companies, with the number covered', () => {
    const holders = types.filter(({ account }) => account);
    expect(holders.map(({ id }) => id)).toEqual(['contacts.company']);
    expect(holders[0]?.account).toEqual([
      expect.objectContaining({ key: 'serviceType' }),
      expect.objectContaining({ key: 'accountNumber', sensitive: true }),
    ]);
    // Or the same value would mean two things on one record.
    const own = holders[0]?.fields.map(({ key }) => key);
    expect(own).not.toEqual(expect.arrayContaining(['serviceType']));
    expect(own).not.toEqual(expect.arrayContaining(['accountNumber']));
  });

  it('masks what opens an account or a door, and what identifies a person', () => {
    const masked = types.flatMap(({ id, fields }) =>
      fields.flatMap(({ key, sensitive }) => (sensitive ? [`${id}/${key}`] : [])),
    );
    expect(masked).toEqual(
      expect.arrayContaining([
        'family.person/passportNumber',
        'finance.checking/accountNumber',
        'finance.checking/iban',
        'finance.credit-card/cardNumber',
        'finance.mortgage/loanNumber',
        'legal.trust/taxId',
        'property.domain/transferCode',
        'business.company/taxId',
        'passwords.code/code',
        'passwords.pin/pin',
        'passwords.access/instructions',
        'passwords.login/password',
      ]),
    );
  });

  it.each([
    ['family.person', 'passportExpires'],
    ['finance.credit-card', 'expires'],
    ['property.vehicle', 'registrationExpires'],
    ['property.vehicle', 'warrantyExpires'],
    ['property.valuable', 'warrantyExpires'],
    ['property.domain', 'expires'],
    ['legal.power-of-attorney', 'expires'],
    ['business.company', 'licenceExpires'],
    ['taxes.year', 'dueDate'],
  ])('%s reminds of %s', (type, field) => {
    expect(pageType(type)?.reminders.map((rule) => rule.field)).toContain(field);
  });
});

describe('document types', () => {
  it('keeps the critical ones on every device', () => {
    const kept = documents.filter(({ offline }) => offline).map(({ id }) => id);
    expect(kept.toSorted()).toEqual([
      'family.birth-certificate',
      'family.citizenship-certificate',
      'family.driving-licence',
      'family.health-card',
      'family.national-id',
      'family.passport',
      'family.residence-permit',
      'family.social-security-card',
      'insurance.card',
      'insurance.declarations',
      'insurance.policy',
      'legal.codicil',
      'legal.health-directive-document',
      'legal.power-of-attorney-document',
      'legal.trust-certificate',
      'legal.trust-document',
      'legal.will-document',
      'property.vehicle-registration',
    ]);
  });

  const settledBy = (text: string) =>
    documents.flatMap(({ id, anchors = [] }) =>
      anchors.some((anchor) => new RegExp(anchor, 'i').test(text)) ? [id] : [],
    );

  it.each([
    ['P<UTOERIKSSON<<ANNA<MARIA<<<<<<<<<<<<<<<<<<<', 'family.passport'],
    ['P<D<<MUSTERMANN<<ERIKA<<<<<<<<<<<<<<<<<<<<<<', 'family.passport'],
    ['This is the LAST WILL AND TESTAMENT of Ann Lee', 'legal.will-document'],
    ['Lasting Power of Attorney', 'legal.power-of-attorney-document'],
    ['THIS DECLARATION OF TRUST is made on', 'legal.trust-document'],
    ['Form W-2 Wage and Tax Statement', 'taxes.wage-statement'],
    ['P60 End of Year Certificate', 'taxes.wage-statement'],
    ['Notice of Assessment 2026', 'taxes.assessment'],
    ['Vehicle Registration Certificate (V5C)', 'property.vehicle-registration'],
    ['Certificate of Incorporation of a Private Limited Company', 'business.formation'],
    ['MORTGAGE STATEMENT', 'finance.loan-statement'],
  ])('knows %j as %s', (text, id) => {
    expect(settledBy(text)).toEqual([id]);
  });

  it('settles nothing by a phrase that names another type', () => {
    const wrong = documents.flatMap(({ id, label, hints }) =>
      [label, ...hints].flatMap((phrase) => settledBy(phrase).filter((other) => other !== id)),
    );
    expect(wrong).toEqual([]);
  });
});

describe.each(categories)('category $id', (category) => {
  it('fits the schema', () => {
    validateCategory(category);
    expect(validateCategory.errors ?? []).toEqual([]);
  });

  it('names only types of its own', () => {
    const ids = [...category.types, ...category.documents].map(({ id }) => id);
    expect(ids.filter((id) => !id.startsWith(`${category.id}.`))).toEqual([]);
  });

  it('refers only to what exists', () => {
    for (const type of category.types) {
      const fields = new Map(type.fields.map((field) => [field.key, field]));
      const slotted = (type.slots ?? []).flatMap(({ accepts }) => accepts);
      expect([...type.expects, ...slotted].filter((id) => !docType(id))).toEqual([]);
      expect(type.connects.filter((connect) => !pageType(connect.type))).toEqual([]);
      const keys = type.connects.flatMap(({ byField }) => byField ?? []);
      expect([...keys, ...type.identifiers].filter((key) => !fields.has(key))).toEqual([]);
      expect(type.reminders.filter(({ field }) => fields.get(field)?.kind !== 'date')).toEqual([]);
    }
    const pages = category.documents.flatMap(({ pageTypes }) => pageTypes);
    expect(pages.filter((id) => !pageType(id))).toEqual([]);
  });

  it('expects of a type only documents that can belong to it', () => {
    for (const { id, expects } of category.types) {
      expect(expects.filter((document) => !docType(document)?.pageTypes.includes(id))).toEqual([]);
    }
  });

  it('has unique keys and labels within each parent', () => {
    const groups = [
      category.types.map(({ label }) => label),
      category.documents.map(({ label }) => label),
      ...category.types.flatMap(({ fields, slots = [], reminders }) => [
        fields.map(({ key }) => key),
        fields.map(({ label }) => label),
        slots.map(({ id }) => id),
        reminders.map(({ id }) => id),
        ...fields.map(({ options = [] }) => options.map(({ value }) => value)),
      ]),
    ];
    expect(groups.flatMap(duplicates)).toEqual([]);
  });

  it('has anchors that compile', () => {
    const anchors = category.documents.flatMap((document) => document.anchors ?? []);
    expect(anchors.map((anchor) => new RegExp(anchor, 'i')).length).toBe(anchors.length);
  });
});

describe('countries', () => {
  it('lists every code once', () => {
    expect(COUNTRIES).toHaveLength(249);
    expect(duplicates([...COUNTRIES])).toEqual([]);
    const names = new Intl.DisplayNames('en', { type: 'region', fallback: 'none' });
    expect(COUNTRIES.filter((code) => !names.of(code))).toEqual([]);
  });
});
