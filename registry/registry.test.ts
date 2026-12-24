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

  it('has twelve kinds of insurance, each with a slot for the policy and an end or renewal date', () => {
    const insurance = types.filter(({ id }) => id.startsWith('insurance.'));
    expect(insurance).toHaveLength(12);
    for (const { slots, reminders, identifiers } of insurance) {
      expect(slots?.map(({ id }) => id)).toEqual(['policy']);
      expect(reminders).toHaveLength(1);
      expect(identifiers).toEqual(['policyNumber']);
    }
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
