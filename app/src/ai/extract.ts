import { docType, pageType } from '@deedbox/registry';
import type { FieldDef, PageType } from '@deedbox/registry';
import { normaliseField } from '@deedbox/registry/fields.ts';
import type { FieldValue } from '@deedbox/registry/fields.ts';
import { findAll, validate } from '@deedbox/registry/validators.ts';
import { isDate, today } from '../core/dates.ts';
import { messages } from '../i18n/messages.ts';
import type { DocText, Suggestion, SuggestWithModel } from '../pipeline/types.ts';
import { accountFields, NUMBER, readableFields, SERVICE } from '../suggest/accounts.ts';
import { findPlace } from '../suggest/local.ts';
import { holdsSecret, secretsIn } from '../suggest/secrets.ts';
import en from './messages.en.ts';
import { promptFor, READING_SCHEMA, recordTypes, SHORT } from './prompt.ts';
import type { Reading } from './prompt.ts';
import { readValue } from './promptValues.ts';
import { AiError, checkShape } from './types.ts';
import type { AiProvider } from './types.ts';

const t = messages('ai', en);

type Field = Suggestion['fields'][number];

/** Compared without white space, which text recognition and PDF files put anywhere. */
const folded = (text: string) =>
  text.normalize('NFKC').replaceAll(/\s+/g, '').replaceAll('‹', '<').toLowerCase();

/** The page a quote is on. A model that quotes well sometimes counts the pages badly. */
export function findQuote(pages: DocText['pages'], quote: string, page: number): number | null {
  const wanted = folded(quote);
  if (!wanted) return null;
  const found = pages.filter(({ text }) => folded(text).includes(wanted)).map(({ n }) => n);
  return found.includes(page) ? page : (found[0] ?? null);
}

function warningFor(def: FieldDef, value: FieldValue, quote: string): string | undefined {
  if (def.validator && typeof value === 'string') {
    const { ok, warning } = validate(def.validator, value);
    return ok ? warning : 'check-digit';
  }
  if (def.kind !== 'date') return undefined;
  return findAll(quote).find((found) => found.kind === 'date' && found.warning)?.warning;
}

function readFields(reading: Reading, type: PageType, pages: DocText['pages']): Field[] {
  const fields = new Map<string, Field>();
  const defs = readableFields(type);
  for (const { key, value: text, page: cited, quote } of reading.fields) {
    const def = defs.find((field) => field.key === key);
    const value = def && text !== null ? readValue(def, text) : null;
    if (!def || value === null || fields.has(key)) continue;
    const page = findQuote(pages, quote, cited);
    const warning = page === null ? 'unverified' : warningFor(def, value, quote);
    fields.set(key, {
      key,
      value,
      ...(def.sensitive && { sensitive: true }),
      from: 'model',
      page,
      quote: page === null ? null : quote.trim(),
      ...(warning && { warning }),
    });
  }
  return [...fields.values()];
}

/** What a rule found on this device is surer than what a model says. */
function keepLocal(local: Suggestion, type: PageType, read: Field[]): Field[] {
  const kept = local.fields.filter(({ key, value, e }) => {
    const def = readableFields(type).find((field) => field.key === key);
    if (!def) return false;
    // The rules only count words for it.
    if (key === SERVICE && read.some((one) => one.key === SERVICE)) return false;
    return e ? type.id === local.pageType : normaliseField(def, value) !== null;
  });
  const keys = new Set(kept.map(({ key }) => key));
  return [...kept, ...read.filter(({ key }) => !keys.has(key))];
}

/**
 * Titles, summaries, keywords and reminders are searched and shown openly, so no secret may be in
 * them.
 */
function secretsOf(reading: Reading, type: PageType | undefined, fields: Field[]): string[] {
  const defs = [...(type ? readableFields(type) : []), ...accountFields];
  const isSensitive = (key: string) => defs.some((def) => def.key === key && def.sensitive);
  return secretsIn([
    ...fields.filter(({ sensitive }) => sensitive).map(({ value }) => value),
    ...reading.fields.filter(({ key }) => isSensitive(key)).map(({ value }) => value),
  ]);
}

const accountNumbersOf = (fields: readonly { key: string; value: unknown }[]) =>
  secretsIn(fields.filter(({ key }) => key === NUMBER).map(({ value }) => value));

/** Null when nothing is left to show. */
function clean(text: string | null, longest: number, secrets: readonly string[]): string | null {
  const plain = (text ?? '').replaceAll(/\s+/g, ' ').trim().slice(0, longest);
  return holdsSecret(plain, secrets) ? null : plain || null;
}

function readReminders(
  reading: Reading,
  local: Suggestion['reminders'],
  from: string,
  secrets: readonly string[],
) {
  const known = new Set(local.map(({ due }) => due));
  const added = reading.reminders.filter(({ title, date }) => {
    const isNew = title.trim() !== '' && isDate(date) && date >= from && !known.has(date);
    if (isNew) known.add(date);
    return isNew;
  });
  return added.map(({ title, date }) => ({
    ruleId: null,
    // The day still counts, whatever the title gave away.
    title: clean(title, 120, secrets) ?? t('dayInDocument'),
    due: date,
  }));
}

async function ask(
  ai: AiProvider,
  text: DocText,
  candidates: readonly string[],
  signal: AbortSignal,
) {
  const send = async (maxChars: number) => {
    const { detailed, ...prompt } = promptFor(text, candidates, maxChars);
    const answer = await ai.generateStructured({ ...prompt, signal });
    if (!checkShape(READING_SCHEMA, answer)) throw new AiError('bad-output');
    return { reading: answer as Reading, detailed };
  };
  try {
    return await send(ai.maxInputChars);
  } catch (error) {
    if (!(error instanceof AiError && error.kind === 'too-long')) throw error;
    return send(Math.min(ai.maxInputChars, SHORT) / 2);
  }
}

function chosenType({ typeId, documentTypeId }: Reading, detailed: string[]): string | null {
  const [named = null] = recordTypes(typeId);
  if (typeId !== null && pageType(typeId)) return named;
  const possible = [...recordTypes(typeId), ...recordTypes(documentTypeId)];
  return detailed.find((id) => possible.includes(id)) ?? possible[0] ?? null;
}

/** `type` is what the model chose, if it chose any. */
function mergeTypes(local: Suggestion, reading: Reading, type: PageType | undefined) {
  if (!type) {
    const { docType: document, pageType: record, types } = local;
    return { docType: document, pageType: record, types };
  }
  const fits = (id: string | null) => id !== null && docType(id)?.pageTypes.includes(type.id);
  const document = [reading.documentTypeId, reading.typeId, local.docType].find(fits) ?? null;
  // The list may name documents or records, and the first choice has to be of the same sort.
  const best = document !== null && local.types.some(({ id }) => docType(id)) ? document : type.id;
  // The model settles what was open. Where the rules were sure of something else, a person decides.
  const others = local.types.length === 1 ? local.types.filter(({ id }) => id !== best) : [];
  return { docType: document, pageType: type.id, types: [{ id: best, score: 1 }, ...others] };
}

/** Everything in the result is a proposal, which somebody reviews. */
export const suggestWithModel: SuggestWithModel = async (ai, v, text, local, signal) => {
  const candidates = [
    ...new Set([
      ...(local.pageType === null ? [] : [local.pageType]),
      ...local.types.flatMap(({ id }) => recordTypes(id)),
    ]),
  ];
  const first = await ask(ai, text, candidates, signal);
  let { reading } = first;
  const typeId = chosenType(reading, first.detailed);
  if (typeId !== null && !first.detailed.includes(typeId)) {
    // It chose without having seen the fields of this type.
    ({ reading } = await ask(ai, text, [typeId], signal));
  }
  const type = pageType(typeId ?? local.pageType ?? '');
  const isSameType = type === undefined || type.id === local.pageType;
  const all = type ? keepLocal(local, type, readFields(reading, type, text.pages)) : local.fields;
  // What was found stays secret, also where the type that the model chose has no field for it.
  const secrets = secretsOf(reading, type, [...local.fields, ...all]);
  const numbers = accountNumbersOf([...local.fields, ...reading.fields]);
  const fields = all.flatMap((field): Field[] => {
    const { key, quote, sensitive, value } = field;
    if (sensitive) return [field];
    // The service becomes the name of an account and of its folder, which nothing covers.
    const hidden = key === SERVICE ? secrets : numbers;
    if (typeof value === 'string' && holdsSecret(value, hidden)) return [];
    return [quote !== null && holdsSecret(quote, numbers) ? { ...field, quote: null } : field];
  });
  const words = reading.keywords.flatMap((word) => clean(word, 40, secrets) ?? []);
  const reminders = isSameType ? local.reminders : [];
  // The local ones are for the type that this device took it for.
  const { connections, institution, pageId, pages } = isSameType
    ? local
    : await findPlace(v, text, type, fields);
  return {
    tier: 'model',
    ...mergeTypes(local, reading, typeId === null ? undefined : type),
    pageId,
    pages,
    title: clean(reading.title, 120, secrets) ?? local.title,
    summary: clean(reading.summary, 600, secrets) ?? local.summary,
    keywords: words.length > 0 ? [...new Set(words)].slice(0, 8) : local.keywords,
    fields,
    reminders: [
      ...reminders,
      ...readReminders(reading, reminders, today(v.app.clock.now()), secrets),
    ],
    connections,
    institution,
  };
};
