import { PERSON } from '@deedbox/registry/readiness.ts';
import type {
  Readiness,
  ReadinessArea,
  ReadinessCondition,
  ReadinessItem,
} from '@deedbox/registry/readiness.ts';
import { openReminders } from '../reminders/open.ts';
import { live } from '../sync/registers.ts';
import { readField } from '../vault/fieldLock.ts';
import { documentTypesOn } from '../vault/missing.ts';
import type { Model, Page } from '../vault/model.ts';

export type Answer = 'yes' | 'no';
export type Answers = Readonly<Record<string, Answer | undefined>>;

export interface ItemResult {
  item: ReadinessItem;
  /** False when an answer says that it is not about this household. */
  applies: boolean;
  /** From 0 to 1. In between when only some of the records have what is asked for. */
  done: number;
  /** The records that lack something, by title. */
  gaps: Page[];
}

export interface AreaResult {
  area: ReadinessArea;
  /** From 0 to 100, or null when nothing in it applies. */
  score: number | null;
  items: ItemResult[];
}

export interface Suggestion extends ItemResult {
  area: ReadinessArea;
  /** What the score rises by when this is done and nothing else changes. */
  gain: number;
}

export interface Score {
  /** From 0 to 100. */
  score: number;
  areas: AreaResult[];
  /** What is still open, the greatest gain first. */
  suggestions: Suggestion[];
}

type Facts = Pick<Model, 'pages' | 'files'>;
type Met = Pick<ItemResult, 'done' | 'gaps'>;

const once = (isMet: boolean): Met => ({ done: isMet ? 1 : 0, gaps: [] });

function onEach(pages: Page[], isMet: (page: Page) => boolean): Met {
  const gaps = pages.filter((page) => !isMet(page));
  return { done: pages.length > 0 ? 1 - gaps.length / pages.length : 0, gaps };
}

/** A locked value counts: that there is one can be seen without opening it. */
const hasField = (page: Page, keys: string[]) =>
  keys.some((key) => readField(page, key).state !== 'empty');

const isWritten = ({ files }: Facts, { doc, id }: Page) =>
  Boolean(doc.notes.v?.trim()) ||
  Object.values(live(doc.fields)).some(({ e, v }) => v !== null || e !== undefined) ||
  [...files.value.values()].some(({ pageId }) => pageId === id);

const hasReminder = (page: Page) => openReminders(page).length > 0;

function check(condition: ReadinessCondition, model: Facts, pages: Page[], answers: Answers): Met {
  const ofType = (types: string[]) => pages.filter(({ type }) => type && types.includes(type.id));
  const hasDocument = (page: Page, documents: string[]) => {
    const present = documentTypesOn(model, page);
    return documents.some((id) => present.has(id));
  };
  switch (condition.kind) {
    case 'record':
      return once(
        ofType(condition.types).some((page) => !condition.written || isWritten(model, page)),
      );
    case 'field':
      return onEach(ofType(condition.types), (page) => hasField(page, condition.fields));
    case 'document':
      return once(pages.some((page) => hasDocument(page, condition.documents)));
    case 'person-document':
      return onEach(ofType([PERSON]), (page) => hasDocument(page, condition.documents));
    case 'reminder':
      return onEach(ofType(condition.types), hasReminder);
    case 'question':
      return once(answers[condition.question] === 'yes');
  }
}

/** Sums of fractions such as thirds end just below the whole number they stand for. */
const whole = (value: number) => Math.floor(value + 1e-9);

const sum = (items: ItemResult[], of: (one: ItemResult) => number) =>
  items.reduce((total, one) => total + of(one), 0);
const worth = ({ item }: ItemResult) => item.points;
const earned = ({ item, done }: ItemResult) => item.points * done;

/** The record types that a suggestion to make a record would bring. */
const madeBy = ({ item: { condition } }: ItemResult) =>
  condition.kind === 'record' ? condition.types : [];

const needsRecord = ({ kind, ...condition }: ReadinessCondition) => {
  if (kind === 'person-document') return [PERSON];
  return (kind === 'field' || kind === 'reminder') && 'types' in condition ? condition.types : [];
};

/**
 * What does not apply gives its points to the rest of its area, and an area in which nothing
 * applies gives them to the other areas. So whoever has done all that applies has 100.
 */
export function compute(registry: Readiness, model: Facts, answers: Answers): Score {
  const pages = [...model.pages.value.values()]
    .filter(({ doc }) => doc.archived.v !== true)
    .toSorted((a, b) => a.title.localeCompare(b.title) || (a.id < b.id ? -1 : 1));

  const results = registry.areas.map((area) => {
    const items = area.items.map((item): ItemResult => ({
      item,
      applies: item.unless === undefined || answers[item.unless] !== 'no',
      ...check(item.condition, model, pages, answers),
    }));
    const applying = items.filter(({ applies }) => applies);
    return { area, items, applying, weight: sum(items, worth), points: sum(applying, worth) };
  });
  const inUse = results.filter(({ points }) => points > 0);
  const shareOf = (weight: number) =>
    (100 * weight) / inUse.reduce((total, one) => total + one.weight, 0);

  const exact = inUse.reduce(
    (total, { applying, points, weight }) =>
      total + (shareOf(weight) * sum(applying, earned)) / points,
    0,
  );
  const open = inUse.flatMap(({ area, applying, points, weight }) =>
    applying
      .filter(({ done }) => done < 1)
      .map((one) => ({
        ...one,
        area,
        exact: (shareOf(weight) * (worth(one) - earned(one))) / points,
      })),
  );
  // There is nothing to fill in on a record that has to be made first.
  const toMake = new Set(open.flatMap(madeBy));
  const isPossible = ({ item, gaps }: ItemResult) =>
    gaps.length > 0 || !needsRecord(item.condition).some((type) => toMake.has(type));

  return {
    score: whole(exact),
    areas: results.map(({ area, items, applying, points }) => ({
      area,
      items,
      score: points > 0 ? whole((100 * sum(applying, earned)) / points) : null,
    })),
    suggestions: open
      .filter(isPossible)
      // Differences that only come from the order of the sums must not change the ranking.
      .toSorted((a, b) => (Math.abs(a.exact - b.exact) < 1e-9 ? 0 : b.exact - a.exact))
      .map(({ exact: rise, ...one }) => ({ ...one, gain: whole(exact + rise) - whole(exact) })),
  };
}

export type Level = 'start' | 'progress' | 'good' | 'ready';

/** Fixed, so that the same score always means the same. */
export function levelOf(score: number): Level {
  if (score >= 90) return 'ready';
  if (score >= 70) return 'good';
  return score >= 40 ? 'progress' : 'start';
}
