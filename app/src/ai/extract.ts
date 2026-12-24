import { docType, pageType } from '@deedbox/registry';
import type { FieldDef, PageType } from '@deedbox/registry';
import { normaliseField } from '@deedbox/registry/fields.ts';
import type { FieldValue } from '@deedbox/registry/fields.ts';
import { findAll, validate } from '@deedbox/registry/validators.ts';
import { isDate, today } from '../core/dates.ts';
import type { DocText, Suggestion, SuggestWithModel } from '../pipeline/types.ts';
import type { OpenVault } from '../vault/open.ts';
import { promptFor, READING_SCHEMA, recordTypes, SHORT } from './prompt.ts';
import type { Reading } from './prompt.ts';
import { readValue } from './promptValues.ts';
import { AiError, checkShape } from './types.ts';
import type { AiProvider } from './types.ts';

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
  for (const { key, value: text, page: cited, quote } of reading.fields) {
    const def = type.fields.find((field) => field.key === key);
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
    const def = type.fields.find((field) => field.key === key);
    if (!def) return false;
    return e ? type.id === local.pageType : normaliseField(def, value) !== null;
  });
  const keys = new Set(kept.map(({ key }) => key));
  return [...kept, ...read.filter(({ key }) => !keys.has(key))];
}

const bare = (text: string) =>
  text
    .normalize('NFKC')
    .replaceAll(/[^\p{L}\p{N}]/gu, '')
    .toLowerCase();

/** Titles, summaries and keywords are searched and shown openly, so no secret may be in them. */
function withoutSecrets(reading: Reading, type: PageType | undefined, fields: Field[]) {
  const secrets = [
    ...fields.filter(({ sensitive }) => sensitive).map(({ value }) => value),
    ...reading.fields
      .filter(({ key }) => type?.fields.some((def) => def.key === key && def.sensitive))
      .map(({ value }) => value),
  ]
    .map((value) => (typeof value === 'string' ? bare(value) : ''))
    // One or two characters would be found in every sentence.
    .filter((secret) => secret.length > 2);
  const clean = (text: string | null, longest: number) => {
    const plain = (text ?? '').replaceAll(/\s+/g, ' ').trim().slice(0, longest);
    return secrets.some((secret) => bare(plain).includes(secret)) ? null : plain || null;
  };
  return {
    title: clean(reading.title, 120),
    summary: clean(reading.summary, 600),
    keywords: [...new Set(reading.keywords.flatMap((word) => clean(word, 40) ?? []))].slice(0, 8),
  };
}

function readReminders(reading: Reading, local: Suggestion['reminders'], from: string) {
  const known = new Set(local.map(({ due }) => due));
  const added = reading.reminders.filter(({ title, date }) => {
    const isNew = title.trim() !== '' && isDate(date) && date >= from && !known.has(date);
    if (isNew) known.add(date);
    return isNew;
  });
  return added.map(({ title, date }) => ({
    ruleId: null,
    title: title.trim().slice(0, 120),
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
function mergeTypes(v: OpenVault, local: Suggestion, reading: Reading, type: PageType | undefined) {
  if (!type) {
    const { docType: document, pageType: record, types, pageId, pages } = local;
    return { docType: document, pageType: record, types, pageId, pages };
  }
  const fits = (id: string | null) => id !== null && docType(id)?.pageTypes.includes(type.id);
  const document = [reading.documentTypeId, reading.typeId, local.docType].find(fits) ?? null;
  // The list may name documents or records, and the first choice has to be of the same sort.
  const best = document !== null && local.types.some(({ id }) => docType(id)) ? document : type.id;
  // The model settles what was open. Where the rules were sure of something else, a person decides.
  const others = local.types.length === 1 ? local.types.filter(({ id }) => id !== best) : [];
  const isOfType = (id: string) => v.model.pages.value.get(id)?.type?.id === type.id;
  return {
    docType: document,
    pageType: type.id,
    types: [{ id: best, score: 1 }, ...others],
    pageId: local.pageId !== null && isOfType(local.pageId) ? local.pageId : null,
    pages: local.pages.filter(({ id }) => isOfType(id)),
  };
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
  const fields = type
    ? keepLocal(local, type, readFields(reading, type, text.pages))
    : local.fields;
  const said = withoutSecrets(reading, type, fields);
  const reminders = isSameType ? local.reminders : [];
  return {
    tier: 'model',
    ...mergeTypes(v, local, reading, typeId === null ? undefined : type),
    title: said.title ?? local.title,
    summary: said.summary ?? local.summary,
    keywords: said.keywords.length > 0 ? said.keywords : local.keywords,
    fields,
    reminders: [...reminders, ...readReminders(reading, reminders, today(v.app.clock.now()))],
    connections: isSameType ? local.connections : [],
    institution: local.institution,
  };
};
