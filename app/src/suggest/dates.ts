import { registry } from '@deedbox/registry';
import type { FieldDef } from '@deedbox/registry';
import type { Found } from '@deedbox/registry/validators.ts';
import { literal } from './literal.ts';

/** How far before its date a label may start. */
const REACH = 70;

const START = [
  'start date',
  'effective date',
  'effective from',
  'commencement date',
  'commences',
  'valid from',
  'starts',
  'begins',
  'period of insurance',
  'policy period',
  'period of cover',
  'from',
];
const END = [
  'end date',
  'expiry date',
  'expiration date',
  'date of expiry',
  'expires',
  'expires on',
  'expiry',
  'valid until',
  'valid to',
  'ends on',
  'ends',
  'until',
];
const VALUED = ['value on', 'valued on', 'date of valuation', 'valuation date', 'as at', 'as of'];

/** What documents print before a date, besides the label of the field. */
const PRINTED: Record<string, readonly string[]> = {
  acquiredDate: ['date of issue', 'issued on', 'issue date'],
  annualReportDue: ['due date', 'must be filed by', 'file by'],
  awardVests: ['vests on', 'vesting date', 'next vesting'],
  balanceDate: [
    'statement date',
    'closing balance',
    'balance as at',
    'as at',
    'as of',
    'closing date',
  ],
  birthDate: ['date of birth', 'birth date', 'born', 'born on', 'dob'],
  contractEnds: END,
  dueDate: ['due date', 'file by', 'filing deadline', 'must reach us by'],
  endDate: [
    ...END,
    'final payment',
    'last payment',
    'maturity date',
    'last day',
    'last day of employment',
  ],
  expires: END,
  filedDate: ['date filed', 'submitted on', 'received on'],
  fixedUntil: ['fixed until', 'fixed rate until', 'fixed rate period ends', 'initial rate ends'],
  inspectionDue: ['next inspection due', 'next test due', 'inspection expires', ...END],
  keepUntil: ['keep until'],
  leaseEnds: ['lease end date', 'tenancy ends', ...END],
  licenceExpires: ['licence expires', 'license expires', ...END],
  marriageDate: ['date of marriage', 'married on', 'were married on'],
  maturityDate: ['maturity date', 'matures', 'term ends', ...END],
  openedDate: ['date opened', 'account opened', 'opening date'],
  paymentDue: ['pay by', 'payment due by', 'payment due date', 'due date', 'amount due by'],
  payoutDate: ['first payment', 'annuity start date', 'retirement date'],
  propertyTaxDue: ['due date', 'due by', 'pay by', 'payable by'],
  purchaseDate: [
    'date of purchase',
    'purchase date',
    'purchased on',
    'sale date',
    'order date',
    'date of sale',
  ],
  registeredDate: ['registration date', 'created on', 'creation date'],
  registrationExpires: ['registration expiry', ...END],
  renewalDate: ['renews on', 'renews', 'renewal due', 'renewal', 'next renewal', ...END],
  repaymentStarts: ['first payment due', 'repayments start', 'first repayment'],
  reviewDate: ['review by', 'to be reviewed on'],
  serviceDate: ['date of service', 'service on'],
  serviceDue: ['next service due', 'service due'],
  signedDate: ['signed on', 'date signed', 'dated', 'signed this', 'executed on'],
  startDate: START,
  vaccinationDue: ['next dose', 'next vaccination due', 'booster due', 'next due', ...END],
  valueDate: VALUED,
  warrantyExpires: [
    'warranty expires',
    'warranty until',
    'warranty ends on',
    'guarantee ends',
    ...END,
  ],
  writtenDate: ['written on', 'dated'],
  // The four documents of a person share these, and the type of the document tells which is meant.
  passportExpires: END,
  nationalIdExpires: END,
  drivingLicenceExpires: END,
  healthCardExpires: END,
};

function patternOf(labels: Iterable<string>): RegExp {
  const spelt = [...new Set([...labels].map((label) => label.toLowerCase()))]
    .toSorted((a, b) => b.length - a.length)
    .map((label) => literal(label).replaceAll(' ', String.raw`\s+`));
  return new RegExp(String.raw`(?<![\p{L}\p{N}])(?:${spelt.join('|')})(?![\p{L}\p{N}])`, 'giu');
}

const labelsOf = ({ key, label }: FieldDef) => [label, ...(PRINTED[key] ?? [])];

const isDate = ({ kind }: FieldDef) => kind === 'date';
const ANY = patternOf(
  registry.categories.flatMap(({ types }) =>
    types.flatMap(({ fields }) => fields.filter(isDate).flatMap(labelsOf)),
  ),
);

const RANGE = /^\s*(?:to|until|till|through|and|-|–|—)\s*(?:midnight on\s*)?$/i;

export interface LabelledDate {
  found: Found;
  /** In small letters, with single spaces. */
  label: string;
  /** Where the label begins. */
  start: number;
}

/** The dates of a page that have a label before them, on their line or alone on the line above. */
export function labelledDates(text: string, all: readonly Found[]): LabelledDate[] {
  const dates = all.filter(({ kind }) => kind === 'date');
  return dates.flatMap((found, i): LabelledDate[] => {
    const before = dates[i - 1];
    const between = before && text.slice(before.end, found.start);
    if (before && between !== undefined && RANGE.test(between)) {
      return [{ found, label: 'end date', start: before.start }];
    }
    const from = Math.max(before?.end ?? 0, found.start - REACH);
    const lines = text.slice(from, found.start);
    const labels = [...lines.matchAll(ANY)];
    const last = labels.at(-1);
    if (!last) return [];
    const isAbove = lines.slice(last.index).includes('\n');
    // Under a row of headings, the last heading is not the one of the first date.
    const line = lines.slice(0, last.index).split('\n').at(-1) ?? '';
    if (isAbove && line.match(ANY)) return [];
    const label = last[0].toLowerCase().replaceAll(/\s+/g, ' ');
    return [{ found, label, start: from + last.index }];
  });
}

/** Whether this label is what Deedbox calls the field itself. */
export function isNameOf(def: FieldDef, label: string): boolean {
  return def.label.toLowerCase() === label;
}

/** Whether a date with this label belongs in this field. */
export function isLabelOf(def: FieldDef, label: string): boolean {
  return labelsOf(def).some((one) => one.toLowerCase() === label);
}
