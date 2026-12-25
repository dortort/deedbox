import type { FieldDef, PageType } from '@deedbox/registry';
import { normaliseField } from '@deedbox/registry/fields.ts';
import { findAll } from '@deedbox/registry/validators.ts';
import type { Found } from '@deedbox/registry/validators.ts';
import type { DocText, Suggestion } from '../pipeline/types.ts';
import { accountFields, accountNumberOn, isBill, NUMBER, serviceOn } from './accounts.ts';
import { isLabelOf, isNameOf, labelledDates } from './dates.ts';
import type { LabelledDate } from './dates.ts';
import type { Mention } from './institutions.ts';
import { passportFields } from './passport.ts';

type Field = Suggestion['fields'][number];

/** The fields of a person that only one type of document fills. */
const OWN_FIELDS: Record<string, string> = {
  'family.passport': 'passport',
  'family.national-id': 'nationalId',
  'family.driving-licence': 'drivingLicence',
  'family.health-card': 'healthCard',
};

function fieldsFor(type: PageType, documentType: string): FieldDef[] {
  const own = OWN_FIELDS[documentType];
  const others = Object.values(OWN_FIELDS).filter((prefix) => prefix !== own);
  return type.fields.filter(({ key }) => !others.some((prefix) => key.startsWith(prefix)));
}

export interface ReadPage {
  n: number;
  text: string;
  found: Found[];
  dates: LabelledDate[];
}

export function readPages({ pages }: DocText): ReadPage[] {
  return pages.map(({ n, text }) => {
    const found = findAll(text);
    return { n, text, found, dates: labelledDates(text, found) };
  });
}

/** The field of a record that names its insurer, bank or shop. */
export function companyField(type: PageType): FieldDef | undefined {
  const keys = type.connects
    .filter((rule) => rule.type === 'contacts.company')
    .map(({ byField }) => byField);
  // Only an institution the record is about. The accountant of a company is another matter.
  return type.fields.find(({ key, primary }) => primary && keys.includes(key));
}

/** What the validators find in a document, in the fields that the type of record has for it. */
export function fieldsIn(
  pages: readonly ReadPage[],
  o: {
    type: PageType;
    documentType: string;
    /** With the page of the document it is on, and the name that the household uses. */
    company: { mention: Mention; page: ReadPage; name: string } | null;
    now: number;
  },
): Field[] {
  const defs = fieldsFor(o.type, o.documentType);
  const fields = new Map<string, Field>();
  const add = (
    def: FieldDef,
    raw: unknown,
    { n, text }: ReadPage,
    { kind, start, end, warning }: Pick<Found, 'start' | 'end' | 'warning'> & Partial<Found>,
  ) => {
    const value = normaliseField(def, raw);
    if (value === null || fields.has(def.key)) return;
    // The coded lines of a passport hold its number, also in the quote for a name.
    const isSecret = kind === 'mrz' && !def.sensitive;
    fields.set(def.key, {
      key: def.key,
      value,
      ...(def.sensitive && { sensitive: true as const }),
      from: 'validator',
      page: n,
      quote: isSecret ? null : text.slice(start, end).replaceAll(/\s+/g, ' ').trim(),
      ...(warning && { warning }),
    });
  };

  for (const page of pages) {
    for (const found of page.found) {
      if (found.kind === 'mrz' && o.documentType === 'family.passport') {
        const values = passportFields(found.value, o.now);
        for (const def of defs) add(def, values[def.key], page, found);
      }
      const def = defs.find(({ validator }) => validator === found.kind);
      if (def) add(def, found.value, page, found);
    }
  }
  // The end of the cover stands before the renewal date, and would do for one where there is none.
  for (const isLabel of [isNameOf, isLabelOf]) {
    for (const page of pages) {
      for (const { found, label, start } of page.dates) {
        const def = defs.find((one) => one.kind === 'date' && isLabel(one, label));
        if (def) add(def, found.value, page, { ...found, start });
      }
    }
  }
  const def = o.company && companyField(o.type);
  if (def && o.company) add(def, o.company.name, o.company.page, o.company.mention);
  if (isBill(o.documentType)) {
    for (const page of pages) {
      const dates = page.found.filter(({ kind }) => kind === 'date').map(({ start }) => start);
      for (const one of accountFields) {
        const place = one.key === NUMBER ? accountNumberOn(page.text, dates) : serviceOn(page.text);
        if (place) add(one, place.value, page, place);
      }
    }
  }
  return [...fields.values()];
}
