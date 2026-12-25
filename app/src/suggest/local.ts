import { docType, pageType } from '@deedbox/registry';
import type { PageType } from '@deedbox/registry';
import { messages, registryLabel } from '../i18n/messages.ts';
import type { Candidate, DocText, SuggestLocal, Suggestion } from '../pipeline/types.ts';
import { autoReminders } from '../reminders/auto.ts';
import { readField } from '../vault/fieldLock.ts';
import type { Page } from '../vault/model.ts';
import type { OpenVault } from '../vault/open.ts';
import { connectionsOf } from '../vault/ops/connections.ts';
import { isBill } from './accounts.ts';
import { bestRecordType, choicesOf, rankTypes, typeChoicesOf, withoutNumbers } from './classify.ts';
import { isLabelOf } from './dates.ts';
import { embedder, loadModel } from './embed.ts';
import { companyField, fieldsIn, readPages } from './fields.ts';
import type { ReadPage } from './fields.ts';
import { companyFor, institutionIn } from './institutions.ts';
import type { Mention } from './institutions.ts';
import en from './messages.en.ts';
import { passportFields } from './passport.ts';
import { cluesIn, matchRecords, rankRecords, relatedRecords } from './records.ts';

const t = messages('suggest', en);

/** The first pages say what a document is. The rest of a policy is conditions. */
const TELLING_PAGES = 3;
/** Below this a record is not worth offering, and below the next it is not chosen. */
const LEAST = 0.3;
const SURE = 0.5;

const NOTHING: Suggestion = {
  tier: 'local',
  docType: null,
  pageType: null,
  types: [],
  pageId: null,
  pages: [],
  title: null,
  summary: null,
  keywords: [],
  fields: [],
  reminders: [],
  connections: [],
  institution: null,
};

const COMPANY = 'contacts.company';
const isAbout = (type: PageType, target: string) =>
  type.id === target || type.connects.some((rule) => rule.type === target);

function chosen(pages: readonly Candidate<string>[]): string | null {
  const [best, other] = pages;
  return best && !other && best.score >= SURE ? best.id : null;
}

function findInstitution(pages: readonly ReadPage[]): { mention: Mention; page: ReadPage } | null {
  for (const page of pages) {
    const mention = institutionIn(page.text);
    if (mention) return { mention, page };
  }
  return null;
}

/** The company a document is from, under the name that the household uses. */
function companyOn(v: OpenVault, type: PageType, pages: readonly ReadPage[]) {
  const found = isAbout(type, COMPANY) ? findInstitution(pages) : null;
  if (!found) return null;
  const { institution } = found.mention;
  const record = companyFor(v.model.pages.peek().values(), institution);
  return { ...found, name: record?.title ?? institution.name, isNew: record === undefined };
}

async function recordsFor(
  ...ranking: Parameters<typeof rankRecords>
): Promise<Pick<Suggestion, 'pageId' | 'pages'>> {
  const ranked = await rankRecords(...ranking);
  const pages = choicesOf(ranked.filter(({ score }) => score >= LEAST));
  return { pageId: chosen(pages), pages };
}

/** The year on the document, which is not the year somebody was born. */
function yearOn([first]: readonly ReadPage[]): string | undefined {
  const person = pageType('family.person')?.fields.find(({ key }) => key === 'birthDate');
  const births = (first?.dates ?? [])
    .filter(({ label }) => person && isLabelOf(person, label))
    .map(({ found }) => found);
  const date = first?.found.find((found) => found.kind === 'date' && !births.includes(found));
  return date?.value.slice(0, 4);
}

function titleOf(type: string, who: string | undefined, year: string | undefined): string {
  if (who && year) return t('titleOfYear', { type, who, year });
  if (who) return t('titleOf', { type, who });
  return year ? t('titleYear', { type, year }) : type;
}

function companyOf(record: Page | undefined): string | undefined {
  const key = record?.type && companyField(record.type)?.key;
  const read = record && key ? readField(record, key) : null;
  return read?.state === 'value' && typeof read.v === 'string' ? read.v : undefined;
}

function newConnections(v: OpenVault, pageId: string | null, related: readonly Page[]): string[] {
  // A connection that somebody removed counts as known.
  const known = pageId ? connectionsOf(v.model.pages.peek(), pageId) : new Map();
  return related.map(({ id }) => id).filter((id) => id !== pageId && !known.has(id));
}

/**
 * What a document is and where it belongs, worked out on this device. The first call starts
 * loading the model, and compares words until it is there. Sensitive values are marked and not
 * sealed: whoever stores them seals them.
 */
export const suggestLocal: SuggestLocal = async (v, text, fileName) => {
  void loadModel();
  const embed = embedder.peek();
  const now = v.app.clock.now();
  const pages = readPages(text);
  const telling = pages.slice(0, TELLING_PAGES);
  const name = fileName.replace(/\.\w+$/, '').replaceAll(/[_-]+/g, ' ');

  // In a passport's lines the surname has the country before it, without a gap.
  const holders = telling.flatMap(({ found }) =>
    found.flatMap(({ kind, value }) =>
      kind === 'mrz' ? (passportFields(value, now)['legalName'] ?? []) : [],
    ),
  );
  const clues = cluesIn([...telling.map((page) => page.text), ...holders].join('\n'));
  const matches = matchRecords(v.model.pages.peek().values(), clues);
  const identified = matches.filter(({ isIdentified }) => isIdentified);
  const ranking = await rankTypes(
    [name, ...telling.map((page) => page.text)],
    embed,
    new Set(identified.map(({ page }) => page.type?.id ?? '')),
  );
  const types = typeChoicesOf(ranking);
  const type = docType(types[0]?.id ?? '');
  if (!type) return NOTHING;

  const likely = bestRecordType(ranking, type.id);
  const model = embed && ranking.vector && { embed, vector: ranking.vector };
  const { pageId, pages: records } = await recordsFor(
    matches,
    clues,
    type.pageTypes,
    likely,
    model,
  );
  const record = pageId === null ? undefined : v.model.pages.peek().get(pageId);
  // A company that has a name is a better start than a home that has none.
  const isFromCompany = isBill(type.id) && records.length === 0 && findInstitution(telling);
  const recordType = record?.type ?? pageType((isFromCompany ? COMPANY : likely) ?? '');
  if (!recordType) return { ...NOTHING, docType: type.id, types };

  const company = companyOn(v, recordType, telling);
  const fields = fieldsIn(pages, {
    type: recordType,
    documentType: type.id,
    company,
    now,
  });
  const values = Object.fromEntries(fields.map(({ key, value }) => [key, value]));
  const related = relatedRecords(matches, recordType.id);

  const people = related.filter((page) => page.type?.id === 'family.person');
  const person = people.length === 1 ? people[0]?.title : undefined;
  const isPersonal = recordType.id.startsWith('family.');
  const who = isPersonal
    ? (record?.title ?? (values['legalName'] as string | undefined) ?? person)
    : (company?.name ?? companyOf(record) ?? person);
  const year =
    recordType.id === 'taxes.year' && clues.year !== null ? String(clues.year) : yearOn(pages);

  return {
    ...NOTHING,
    docType: type.id,
    pageType: recordType.id,
    types,
    pageId,
    pages: records,
    title: titleOf(registryLabel(type.label), who, year),
    fields,
    reminders: autoReminders(recordType, values).map(({ ruleId, title, due }) => ({
      ruleId,
      title,
      due,
    })),
    connections: newConnections(v, pageId, related),
    institution: company?.isNew ? company.name : null,
  };
};

/** What a value says in words, such as a name or a number. */
const wordsOf = ({ value }: Suggestion['fields'][number]) =>
  [value].flat().filter((part) => typeof part === 'string');

/**
 * Where a document belongs once somebody else has said what it is. It also goes by the names and
 * numbers in `fields` that stand in the document, which may be on its later pages.
 */
export async function findPlace(
  v: OpenVault,
  text: DocText,
  type: PageType,
  fields: Suggestion['fields'],
): Promise<Pick<Suggestion, 'pageId' | 'pages' | 'connections' | 'institution'>> {
  const telling = readPages(text).slice(0, TELLING_PAGES);
  const found = fields.filter(({ page }) => page !== null).flatMap(wordsOf);
  const words = telling.map((page) => page.text).join('\n');
  const clues = cluesIn([words, ...found].join('\n'));
  const matches = matchRecords(v.model.pages.peek().values(), clues);
  const embed = embedder.peek();
  const [vector] = embed ? await embed([withoutNumbers(words)]) : [];
  const model = embed && vector ? { embed, vector } : null;
  const place = await recordsFor(matches, clues, [type.id], type.id, model);
  const company = companyOn(v, type, telling);
  return {
    ...place,
    connections: newConnections(v, place.pageId, relatedRecords(matches, type.id)),
    institution: company?.isNew ? company.name : null,
  };
}
