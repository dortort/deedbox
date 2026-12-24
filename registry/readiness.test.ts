import { Ajv2020 } from 'ajv/dist/2020.js';
import { describe, expect, it } from 'vitest';
import { docType, pageType } from './index.ts';
import { PERSON, readiness } from './readiness.ts';
import type { ReadinessCondition } from './readiness.ts';
import schema from './readiness.schema.json' with { type: 'json' };

const { areas, questions } = readiness;
const items = areas.flatMap((area) => area.items);
const conditions = items.map(({ condition }) => condition);

const typesOf = (c: ReadinessCondition) => ('types' in c ? c.types : []);
const documentsOf = (c: ReadinessCondition) => ('documents' in c ? c.documents : []);

describe('the rules of the readiness score', () => {
  it('fit their schema', () => {
    const validate = new Ajv2020({ allErrors: true, strictTypes: false }).compile(schema);
    validate(readiness);
    expect(validate.errors ?? []).toEqual([]);
  });

  it('cover the eight areas, with a hundred points in all', () => {
    expect(areas.map(({ id }) => id)).toEqual([
      'people',
      'money',
      'insurance',
      'property',
      'legal',
      'work',
      'digital',
      'emergency',
    ]);
    expect(items.reduce((sum, { points }) => sum + points, 0)).toBe(100);
  });

  it('use every ID once, because answers and hidden suggestions are kept by it', () => {
    for (const ids of [items.map(({ id }) => id), questions.map(({ id }) => id)]) {
      expect(new Set(ids).size).toBe(ids.length);
    }
  });

  it('name only record types, fields and documents that exist', () => {
    expect(conditions.flatMap(typesOf).filter((id) => !pageType(id))).toEqual([]);
    expect(conditions.flatMap(documentsOf).filter((id) => !docType(id))).toEqual([]);
    for (const condition of conditions) {
      if (condition.kind !== 'field') continue;
      const { fields, types } = condition;
      // Each type must have one of the fields, or a record of it could never count.
      for (const type of types) {
        const known = pageType(type)?.fields.map(({ key }) => key) ?? [];
        expect(fields.some((key) => known.includes(key))).toBe(true);
      }
      const all = types.flatMap((type) => pageType(type)?.fields ?? []).map(({ key }) => key);
      expect(fields.filter((key) => !all.includes(key))).toEqual([]);
    }
  });

  it('ask a family member only for documents that belong to a person', () => {
    const wrong = conditions
      .filter(({ kind }) => kind === 'person-document')
      .flatMap(documentsOf)
      .filter((id) => !docType(id)?.pageTypes.includes(PERSON));
    expect(wrong).toEqual([]);
  });

  it('expect reminders only where a date gives one', () => {
    const types = conditions.flatMap((c) => (c.kind === 'reminder' ? c.types : []));
    expect(types.length).toBeGreaterThan(0);
    expect(types.filter((id) => pageType(id)?.reminders.length === 0)).toEqual([]);
  });

  it('ask nothing in vain, and refer to no question that nobody is asked', () => {
    const used = [
      ...items.flatMap(({ unless }) => unless ?? []),
      ...conditions.flatMap((c) => (c.kind === 'question' ? c.question : [])),
    ];
    expect([...new Set(used)].toSorted()).toEqual(questions.map(({ id }) => id).toSorted());
  });
});
