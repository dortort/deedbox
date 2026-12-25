import { docType, pageType } from '@deedbox/registry';
import type { FieldDef, PageType } from '@deedbox/registry';
import { messages } from '../i18n/messages.ts';
import { readAccountNumber } from '../vault/fieldLock.ts';
import type { FieldRead } from '../vault/fieldLock.ts';
import type { Page } from '../vault/model.ts';
import { accountsOf } from '../vault/ops/accounts.ts';
import type { Account } from '../vault/ops/accounts.ts';
import { nameKey } from '../vault/ops/connectionsMatch.ts';
import { withoutInstitutions } from './institutions.ts';
import en from './messages.en.ts';
import { bare } from './secrets.ts';

const t = messages('suggest', en);

const BILLS = new Set(['contacts.bill', 'property.utility-bill']);

/** What a bill says about the account it belongs to. */
export const accountFields = pageType('contacts.company')?.account ?? [];

/** Whether a document of this type belongs to a service account when it goes to a company. */
export const isBill = (documentType: string | null) => BILLS.has(documentType ?? '');

/** The keys in `PageType.account`. */
export const SERVICE = 'serviceType';
export const NUMBER = 'accountNumber';

const canHaveBills = (typeId: string) =>
  [...BILLS].some((id) => docType(id)?.pageTypes.includes(typeId));

/**
 * What to read from a document for a record of this type. The account is read also where it has no
 * place, because a person can still choose the company instead of the home that a bill is for.
 */
export const readableFields = ({ fields, id }: PageType): FieldDef[] =>
  canHaveBills(id) ? [...fields, ...accountFields] : fields;

const WORDS = {
  serviceElectricity: 'electricity|electric',
  serviceGas: 'gas|therms',
  serviceInternet: 'internet|broadband|fib(?:re|er)|mbps|wi-?fi',
  serviceMobile: 'mobile (?:plan|number|data|service)|sim(?: card| only)?|wireless|roaming',
  servicePhone: 'landline|home phone|line rental',
  serviceTelevision: 'television|tv|channels',
  serviceWaste: 'refuse|garbage|waste collection|recycling',
  serviceWater: 'water|sewerage|sewer|wastewater',
} as const;

const MENTIONS = Object.entries(WORDS).map(
  ([key, words]) =>
    [
      key as keyof typeof WORDS,
      new RegExp(String.raw`(?<![\p{L}\p{N}])(?:${words})(?![\p{L}\p{N}])`, 'giu'),
    ] as const,
);

interface Service {
  key: keyof typeof WORDS | 'serviceEnergy';
  start: number;
  end: number;
}

/** The service that a text names most often, where it first does. */
function serviceIn(text: string): Service | null {
  const plain = withoutInstitutions(text);
  const found = MENTIONS.flatMap(([key, pattern]) => {
    const [first, ...more] = plain.matchAll(pattern);
    if (!first) return [];
    return [{ key, n: more.length, start: first.index, end: first.index + first[0].length }];
  });
  const [most] = found.toSorted((a, b) => b.n - a.n);
  if (!most) return null;
  const isEnergy = ['serviceElectricity', 'serviceGas'].every((key) =>
    found.some((one) => one.key === key),
  );
  const { key, start, end } = most;
  const isPart = key === 'serviceElectricity' || key === 'serviceGas';
  return { key: isEnergy && isPart ? 'serviceEnergy' : key, start, end };
}

interface Place {
  value: string;
  start: number;
  end: number;
}

/** Under the name that Deedbox gives it, with the words that say so. */
export function serviceOn(text: string): Place | null {
  const found = serviceIn(text);
  return found && { value: t(found.key), start: found.start, end: found.end };
}

/** Only letters stand before the first digit of a part, or a long run of digits takes for ever. */
const VALUE = String.raw`[A-Z]{0,4}[-/]?\d[A-Z\d]*(?:[ \u00a0./-][A-Z]*\d[A-Z\d]*)*`;
const AFTER = String.raw`(?:[ \u00a0]?(?:numbers?|no\b\.?|nr\b\.?|id\b|ref(?:erence)?\b\.?(?: (?:number|no\b\.?))?|#))?`;
const numbersAfter = (labels: string) =>
  new RegExp(
    String.raw`(?<![\p{L}\p{N}])(?:${labels})${AFTER}\s{0,3}[:#]?\s{0,3}(?<value>${VALUE})(?![\p{L}\p{N}])`,
    'giu',
  );
/** The surest label first: a bill can have a number for the customer and one for the account. */
const LABELLED = ['accounts?|acct|a/c', 'customer|client|subscriber|contract|membership'].map(
  numbersAfter,
);

/** What stands beside the account that a company wants its money on. */
const TO_PAY_INTO =
  /\b(?:sort ?code|iban|bic|swift|routing|bank (?:details|account|name|transfer)|beneficiary|payee|bacs)\b/i;
const BESIDE = 80;

/** Bills print one beside the number, which would make another number of it each month. */
const AMOUNT =
  /(?<=\s)(?:[A-Z]{3})?(?:\d{1,3}(?:,\d{3})+\.\d{2}|\d{1,3}(?:\.\d{3})+,\d{2}|\d+[.,]\d{2})(?![./-]?\d)/;
/** Of an amount, which a comma can end the value in the middle of. */
const LONGEST_REST = 20;

const FEWEST_SIGNS = 5;
const MOST_SIGNS = 34;

/** The number of the account a bill is for. `dates` say where dates begin, which are no part of it. */
export function accountNumberOn(text: string, dates: readonly number[]): Place | null {
  for (const pattern of LABELLED) {
    for (const { 0: match, groups, index } of text.matchAll(pattern)) {
      const end = index + match.length;
      if (TO_PAY_INTO.test(text.slice(Math.max(0, index - BESIDE), end + BESIDE))) continue;
      const start = end - (groups?.['value'] ?? '').length;
      const amount = text.slice(start - 1, end + LONGEST_REST).search(AMOUNT);
      const date = dates.find((at) => at >= start && at < end) ?? end;
      const value = text
        .slice(start, amount < 0 ? date : Math.min(date, start - 1 + amount))
        .trim();
      const signs = bare(value).length;
      if (signs < FEWEST_SIGNS || signs > MOST_SIGNS) continue;
      return { value: value.replaceAll(/\s+/g, ' '), start: index, end: start + value.length };
    }
  }
  return null;
}

export interface KnownAccount extends Account {
  number: FieldRead<string>;
}

export const knownAccounts = (page: Page): KnownAccount[] =>
  accountsOf(page).map((account) => ({ ...account, number: readAccountNumber(page, account.id) }));

/** `new` for one that is not there yet, and `unsure` when only a person can tell. */
export type AccountMatch = { id: string } | 'new' | 'unsure';

const serviceKey = (text: string) => serviceIn(text)?.key ?? nameKey(text);

/** The account that a bill with this number or for this service belongs to. */
export function matchAccount(
  accounts: readonly KnownAccount[],
  said: { number: string | null; service: string | null },
): AccountMatch {
  const oneOf = (found: readonly KnownAccount[]): AccountMatch =>
    found.length === 1 && found[0] ? { id: found[0].id } : 'unsure';
  const service = said.service && serviceKey(said.service);
  const ofService = accounts.filter(
    ({ name, serviceType }) => service && [serviceType, name].map(serviceKey).includes(service),
  );
  if (said.number === null) return ofService.length > 0 ? oneOf(ofService) : 'new';

  const number = bare(said.number);
  const same = accounts.filter(
    (one) => one.number.state === 'value' && bare(one.number.v) === number,
  );
  const both = same.filter((one) => ofService.includes(one));
  if (same.length > 0) return oneOf(both.length > 0 ? both : same);
  if (accounts.some((one) => one.number.state === 'locked')) return 'unsure';
  const open = (service ? ofService : accounts).filter((one) => one.number.state === 'empty');
  if (open.length === 0) return 'new';
  return service ? oneOf(open) : 'unsure';
}
