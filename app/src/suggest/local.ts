import { docType, pageType } from '@deedbox/registry';
import type { PageType } from '@deedbox/registry';
import { messages, registryLabel } from '../i18n/messages.ts';
import type { Candidate, SuggestLocal, Suggestion } from '../pipeline/types.ts';
import { autoReminders } from '../reminders/auto.ts';
import { readField } from '../vault/fieldLock.ts';
import type { Page } from '../vault/model.ts';
import type { OpenVault } from '../vault/open.ts';
import { connectionsOf } from '../vault/ops/connections.ts';
import { bestRecordType, choicesOf, rankTypes, typeChoicesOf } from './classify.ts';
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
  const ranked = await rankRecords(matches, clues, type, likely, model);
  const records = choicesOf(ranked.filter(({ score }) => score >= LEAST));
  const pageId = chosen(records);
  const record = pageId === null ? undefined : v.model.pages.peek().get(pageId);
  const recordType = record?.type ?? pageType(likely ?? '');
  if (!recordType) return { ...NOTHING, docType: type.id, types };

  const found = isAbout(recordType, COMPANY) ? findInstitution(telling) : null;
  const companyPage = found && companyFor(v.model.pages.peek().values(), found.mention.institution);
  const company = found && {
    ...found,
    name: companyPage?.title ?? found.mention.institution.name,
  };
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
    institution: company && !companyPage ? company.name : null,
  };
};
