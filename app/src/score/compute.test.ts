import { docType, pageType } from '@deedbox/registry';
import { readiness } from '@deedbox/registry/readiness.ts';
import type { Readiness, ReadinessCondition, ReadinessItem } from '@deedbox/registry/readiness.ts';
import { signal } from '@preact/signals';
import { describe, expect, it } from 'vitest';
import type { Page, VaultFile } from '../vault/model.ts';
import { compute, levelOf } from './compute.ts';
import type { Answers } from './compute.ts';

const register = (v: unknown) => ({ v, t: '1', by: 'ann' });
const REMINDER = { title: 'Renew', due: '2027-01-31', notify: [], repeat: 'NONE' };

interface Spec {
  type: string;
  title?: string;
  archived?: boolean;
  notes?: string;
  fields?: Record<string, object>;
  documents?: string[];
  reminders?: Record<string, object>;
  states?: Record<string, object>;
}

let made = 0;
function page(spec: Spec): Page {
  made += 1;
  const id = String(made);
  const files = (spec.documents ?? []).map((type, i) => [
    `${id}-${i}`,
    register({ docType: type }),
  ]);
  const doc = {
    archived: register(spec.archived ?? false),
    notes: register(spec.notes ?? null),
    fields: spec.fields ?? {},
    files: Object.fromEntries(files),
    reminders: spec.reminders ?? {},
    reminderState: spec.states ?? {},
  };
  const type = pageType(spec.type) ?? null;
  return { id, type, title: spec.title ?? `Page ${id}`, doc } as unknown as Page;
}

function run(rules: Readiness, pages: Page[], answers: Answers = {}, files: VaultFile[] = []) {
  const filed = pages.flatMap((one) =>
    Object.keys(one.doc.files).map((id) => ({ id, pageId: one.id }) as VaultFile),
  );
  const model = {
    pages: signal(new Map(pages.map((one) => [one.id, one]))),
    files: signal(new Map([...filed, ...files].map((one) => [one.id, one]))),
  };
  return compute(rules, model, answers);
}

const item = (
  id: string,
  condition: ReadinessCondition,
  o: { points?: number; unless?: string } = {},
): ReadinessItem => ({ id, label: id, why: id, points: 1, condition, ...o });
const area = (id: string, ...items: ReadinessItem[]) => ({ id, label: id, icon: 'folder', items });
const rules = (...areas: Readiness['areas']): Readiness => ({ questions: [], areas });

const told = (id: string): ReadinessCondition => ({ kind: 'question', question: id });
const doneOf = (condition: ReadinessCondition, pages: Page[], answers: Answers = {}) =>
  run(rules(area('a', item('x', condition))), pages, answers).areas[0]?.items[0]?.done;

/** Does what each suggestion asks for, as a person would. */
function follow(
  condition: ReadinessCondition,
  pages: Page[],
  answers: Record<string, 'yes' | 'no'>,
) {
  const ofType = (types: string[]) => pages.filter(({ type }) => types.includes(type?.id ?? ''));
  const recordsOf = (types: string[]) => {
    if (ofType(types).length === 0) pages.push(page({ type: types[0] ?? '' }));
    return ofType(types);
  };
  const add = (one: Page, type: string) =>
    Object.assign(one.doc.files, { [type]: register({ docType: type }) });
  switch (condition.kind) {
    case 'record':
      for (const one of recordsOf(condition.types))
        one.doc.notes = { v: 'Dear all', t: '1', by: 'ann' };
      return;
    case 'field':
      for (const one of recordsOf(condition.types)) {
        const key = condition.fields.find((k) => one.type?.fields.some((def) => def.key === k));
        Object.assign(one.doc.fields, { [key ?? '']: register('something') });
      }
      return;
    case 'document': {
      const [type = ''] = condition.documents;
      for (const one of recordsOf(docType(type)?.pageTypes ?? [])) add(one, type);
      return;
    }
    case 'person-document':
      for (const one of recordsOf(['family.person'])) add(one, condition.documents[0] ?? '');
      return;
    case 'reminder':
      for (const one of recordsOf(condition.types))
        Object.assign(one.doc.reminders, { r: register(REMINDER) });
      return;
    case 'question':
      answers[condition.question] = 'yes';
  }
}

describe('the score', () => {
  it('is 0 for an empty household', () => {
    const { score, areas } = run(readiness, []);
    expect(score).toBe(0);
    expect(areas.map((one) => one.score)).toEqual([0, 0, 0, 0, 0, 0, 0, 0]);
  });

  it.each([
    ['everything applies', {}],
    [
      'much does not apply',
      { partner: 'no', dependants: 'no', employed: 'no', business: 'no', vehicle: 'no' },
    ],
  ] as const)('is 100 for whoever follows every suggestion, when %s', (_, said) => {
    const pages: Page[] = [];
    const answers: Record<string, 'yes' | 'no'> = { ...said };
    let result = run(readiness, pages, answers);
    for (let steps = 0; result.suggestions.length > 0 && steps < 100; steps += 1) {
      const [next] = result.suggestions;
      if (!next) break;
      follow(next.item.condition, pages, answers);
      const after = run(readiness, pages, answers);
      expect(after.score).toBeGreaterThanOrEqual(result.score);
      result = after;
    }
    expect(result.score).toBe(100);
    expect(result.suggestions).toEqual([]);
    expect(result.areas.every(({ score }) => score === 100 || score === null)).toBe(true);
  });

  it('is never 100 while something is missing', () => {
    const almost = rules(
      area('a', item('much', told('q'), { points: 999 }), item('little', told('r'))),
    );
    expect(run(almost, [], { q: 'yes' }).score).toBe(99);
  });

  it('comes out whole when the parts are thirds', () => {
    const thirds = rules(
      ...['q', 'r', 's'].map((id) => area(id, item(`${id}-item`, told(id), { points: 7 }))),
    );
    expect(run(thirds, [], { q: 'yes', r: 'yes', s: 'yes' }).score).toBe(100);
    expect(run(thirds, [], { q: 'yes' }).score).toBe(33);
  });

  it('says what it means at fixed limits', () => {
    expect([0, 39, 40, 69, 70, 89, 90, 100].map(levelOf)).toEqual([
      'start',
      'start',
      'progress',
      'progress',
      'good',
      'good',
      'ready',
      'ready',
    ]);
  });
});

describe('what does not apply', () => {
  const two = rules(
    area(
      'a',
      item('car', told('car'), { points: 6, unless: 'has-car' }),
      item('home', told('home'), { points: 2 }),
    ),
    area('b', item('will', told('will'), { points: 2 })),
  );

  it('gives its points to the rest of its area', () => {
    expect(run(two, [], { home: 'yes' }).score).toBe(20);
    const dropped = run(two, [], { 'has-car': 'no', home: 'yes' });
    expect(dropped.score).toBe(80);
    expect(dropped.areas[0]?.score).toBe(100);
    expect(dropped.areas[0]?.items.map(({ applies }) => applies)).toEqual([false, true]);
    expect(dropped.suggestions.map(({ item: { id } }) => id)).toEqual(['will']);
  });

  it('gives the points of a whole area to the others', () => {
    const work = rules(
      area('work', item('job', told('job'), { points: 5, unless: 'employed' })),
      ...two.areas,
    );
    const { areas, score } = run(work, [], { employed: 'no', will: 'yes' });
    expect(areas[0]?.score).toBeNull();
    expect(score).toBe(20);
  });

  it('counts while nobody has answered', () => {
    expect(run(two, []).suggestions.map(({ item: { id } }) => id)).toContain('car');
    expect(run(two, [], { 'has-car': 'yes' }).score).toBe(run(two, []).score);
  });
});

describe('conditions', () => {
  it('a record of a type, unless it is archived', () => {
    const will = { kind: 'record', types: ['legal.will', 'legal.trust'] } as const;
    const condition = { ...will, types: [...will.types] };
    expect(doneOf(condition, [page({ type: 'legal.agreement' })])).toBe(0);
    expect(doneOf(condition, [page({ type: 'legal.trust' })])).toBe(1);
    expect(doneOf(condition, [page({ type: 'legal.trust', archived: true })])).toBe(0);
  });

  it('a record that has something in it, when it takes that', () => {
    const types = ['resources.letter'];
    const [type = ''] = types;
    const condition: ReadinessCondition = { kind: 'record', types, written: true };
    expect(doneOf(condition, [page({ type, notes: ' ' })])).toBe(0);
    expect(doneOf(condition, [page({ type, notes: 'In the desk' })])).toBe(1);
    expect(doneOf(condition, [page({ type, fields: { author: register('Ann') } })])).toBe(1);
    const cleared = { author: { ...register(null), del: true } };
    expect(doneOf(condition, [page({ type, fields: cleared })])).toBe(0);
  });

  it('a field on every record, also when its value is locked', () => {
    const condition: ReadinessCondition = {
      kind: 'field',
      types: ['finance.checking'],
      fields: ['accountNumber', 'iban'],
    };
    const sealed = { ...register(null), e: { k: 'k', n: 'n', c: 'c' } };
    const filled = page({ type: 'finance.checking', fields: { iban: sealed } });
    const cleared = { ...register(null), del: true };
    const empty = page({ type: 'finance.checking', fields: { iban: cleared } });
    expect(doneOf(condition, [])).toBe(0);
    expect(doneOf(condition, [filled])).toBe(1);
    expect(doneOf(condition, [filled, empty])).toBe(0.5);
  });

  it('a document in any record, also one that has no entry yet', () => {
    const condition: ReadinessCondition = { kind: 'document', documents: ['property.deed'] };
    const home = page({ type: 'property.real-estate', documents: ['property.survey'] });
    expect(doneOf(condition, [home])).toBe(0);
    expect(
      doneOf(condition, [home, page({ type: 'legal.agreement', documents: ['property.deed'] })]),
    ).toBe(1);
    const waiting = { id: 'f', pageId: null, entry: { docType: 'property.deed' } };
    const model = rules(area('a', item('x', condition)));
    expect(run(model, [home], {}, [waiting as VaultFile]).score).toBe(0);
    expect(run(model, [home], {}, [{ ...waiting, pageId: home.id } as VaultFile]).score).toBe(100);
  });

  it('a document of each person, and says who has none', () => {
    const condition: ReadinessCondition = {
      kind: 'person-document',
      documents: ['family.passport', 'family.national-id'],
    };
    const people = [
      page({ type: 'family.person', title: 'Zoe' }),
      page({ type: 'family.person', title: 'Ann', documents: ['family.national-id'] }),
      page({ type: 'family.person', title: 'Bea' }),
      page({ type: 'family.pet', title: 'Rex' }),
    ];
    const [result] = run(rules(area('a', item('x', condition))), people).suggestions;
    expect(result?.done).toBeCloseTo(1 / 3);
    expect(result?.gaps.map(({ title }) => title)).toEqual(['Bea', 'Zoe']);
    expect(doneOf(condition, people.slice(1, 2))).toBe(1);
  });

  it('a reminder that is still to come', () => {
    const condition: ReadinessCondition = { kind: 'reminder', types: ['insurance.home'] };
    const policy = (repeat: string, state?: object) =>
      page({
        type: 'insurance.home',
        reminders: { r: register({ ...REMINDER, repeat }) },
        ...(state && { states: { r: register(state) } }),
      });
    const done = { doneThrough: '2027-01-31', muted: false };
    expect(doneOf(condition, [page({ type: 'insurance.home' })])).toBe(0);
    expect(doneOf(condition, [policy('NONE')])).toBe(1);
    expect(doneOf(condition, [policy('NONE', done)])).toBe(0);
    expect(doneOf(condition, [policy('YEARLY', done)])).toBe(1);
    expect(doneOf(condition, [policy('YEARLY', { ...done, muted: true })])).toBe(0);
    const removed = { r: { ...register(null), del: true } };
    expect(doneOf(condition, [page({ type: 'insurance.home', reminders: removed })])).toBe(0);
  });

  it('a question that was answered with yes', () => {
    expect(doneOf(told('two-step'), [])).toBe(0);
    expect(doneOf(told('two-step'), [], { 'two-step': 'no' })).toBe(0);
    expect(doneOf(told('two-step'), [], { 'two-step': 'yes' })).toBe(1);
  });
});

describe('suggestions', () => {
  const ids = (rulesToUse: Readiness, pages: Page[] = [], answers: Answers = {}) =>
    run(rulesToUse, pages, answers).suggestions.map((one) => one.item.id);

  it('come with the greatest gain first, and in the order of the rules when it is the same', () => {
    const many = rules(
      area('a', item('a1', told('a1'), { points: 1 }), item('a2', told('a2'), { points: 3 })),
      area('b', item('b1', told('b1'), { points: 1 }), item('b2', told('b2'), { points: 3 })),
    );
    expect(ids(many)).toEqual(['a2', 'b2', 'a1', 'b1']);
    // Dropping something shares its points out in fractions, which must not shuffle the rest.
    const seven = rules(
      area(
        'a',
        item('gone', told('x'), { points: 5, unless: 'gone' }),
        ...['a1', 'a2', 'a3'].map((id) => item(id, told(id))),
      ),
      area('b', item('b1', told('b1'), { points: 3 })),
    );
    expect(ids(seven, [], { gone: 'no' })).toEqual(['b1', 'a1', 'a2', 'a3']);
  });

  it('say by how much the score will rise', () => {
    const pages: Page[] = [];
    const before = run(readiness, pages);
    const [first] = before.suggestions;
    if (!first) throw new Error('nothing is suggested');
    expect(first.gain).toBeGreaterThan(0);
    follow(first.item.condition, pages, {});
    expect(run(readiness, pages).score).toBe(before.score + first.gain);
  });

  it('do not ask for details of a record that has to be made first', () => {
    const wills = rules(
      area(
        'legal',
        item('will', { kind: 'record', types: ['legal.will', 'legal.trust'] }),
        item('executors', {
          kind: 'field',
          types: ['legal.will', 'legal.trust'],
          fields: ['executors'],
        }),
        item('guardians', { kind: 'field', types: ['legal.will'], fields: ['guardians'] }),
      ),
    );
    expect(ids(wills)).toEqual(['will']);
    expect(ids(wills, [page({ type: 'legal.will' })])).toEqual(['executors', 'guardians']);
    // A trust cannot name guardians, so that takes a will after all.
    expect(ids(wills, [page({ type: 'legal.trust' })])).toEqual(['executors', 'guardians']);
  });
});
