import type { Address } from '@deedbox/registry/fields.ts';
import { normaliseField } from '@deedbox/registry/fields.ts';
import type { FieldKind } from '@deedbox/registry';
import type { FieldValue } from '../vault/formats.ts';
import { readField } from '../vault/fieldLock.ts';
import type { Page } from '../vault/model.ts';

/** One contact, with the preferred number and address of each kind first. */
export interface Card {
  isCompany: boolean;
  name: string;
  aliases: string[];
  company: string;
  jobTitle: string;
  phones: string[];
  emails: string[];
  websites: string[];
  addresses: Address[];
  /** 'YYYY-MM-DD', or '' when it is not known in full. */
  birthDate: string;
  /** 'MM-DD' of a birth without its year, which is all that some address books keep. */
  birthday: string;
  notes: string;
}

/** Null when it does not fit the kind. */
export function normalised(kind: FieldKind, value: unknown): FieldValue | null {
  return normaliseField({ key: kind, label: kind, kind }, value);
}

/** What can be passed on of a person or a company. Numbers of identity documents stay out. */
export function cardOf(page: Page): Card {
  const valueOf = (key: string): FieldValue | undefined => {
    const read = readField(page, key);
    return read.state === 'value' ? read.v : undefined;
  };
  const text = (key: string) => {
    const value = valueOf(key);
    return typeof value === 'string' ? value : '';
  };
  const texts = (key: string) => [text(key)].filter(Boolean);
  const aliases = valueOf('aliases');
  const address = valueOf('address');
  return {
    isCompany: page.type?.id === 'contacts.company',
    name: page.title,
    aliases: Array.isArray(aliases) ? aliases.filter((name) => typeof name === 'string') : [],
    company: text('company'),
    jobTitle: text('jobTitle'),
    phones: texts('phone'),
    emails: texts('email'),
    websites: texts('website'),
    addresses:
      typeof address === 'object' && 'lines' in address && 'postcode' in address ? [address] : [],
    birthDate: text('birthDate'),
    birthday: '',
    notes: page.doc.notes.v ?? '',
  };
}
