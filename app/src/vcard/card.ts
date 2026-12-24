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
  /** Without what an older version or another program has stored in some other form. */
  const fitting = <T extends FieldValue>(kind: FieldKind, key: string) => {
    const value = normalised(kind, valueOf(key));
    return value === null ? [] : [value as T];
  };
  const aliases = valueOf('aliases');
  return {
    isCompany: page.type?.id === 'contacts.company',
    name: page.title,
    aliases: Array.isArray(aliases) ? aliases.filter((name) => typeof name === 'string') : [],
    company: text('company'),
    jobTitle: text('jobTitle'),
    phones: fitting<string>('phone', 'phone'),
    emails: fitting<string>('email', 'email'),
    websites: fitting<string>('url', 'website'),
    addresses: fitting<Address>('address', 'address'),
    birthDate: fitting<string>('date', 'birthDate')[0] ?? '',
    birthday: '',
    notes: page.doc.notes.v ?? '',
  };
}
