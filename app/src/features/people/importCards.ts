import type { Address } from '@deedbox/registry/fields.ts';
import { uuid } from '../../core/ids.ts';
import { createLimit } from '../../core/limit.ts';
import { locale } from '../../i18n/messages.ts';
import type { Card } from '../../vcard/card.ts';
import type { FieldValue } from '../../vault/formats.ts';
import type { OpenVault } from '../../vault/open.ts';
import { createPage, editPage } from '../../vault/ops/pages.ts';
import { findDuplicate, identityOfCard, identityOfPage } from './duplicates.ts';
import type { Match } from './duplicates.ts';
import { t } from './strings.ts';

const AT_ONCE = 3;

export interface Draft {
  /** Of the record to be. It stays the same over every attempt, so that none is made twice. */
  id: string;
  card: Card;
  match: Match | null;
}

/** Compared with the contacts of the household and with the cards before it. */
export function draftsOf(v: OpenVault, cards: readonly Card[]): Draft[] {
  const known = [...v.model.pages.peek().values()].flatMap((page) => identityOfPage(page) ?? []);
  return cards.map((card) => {
    const identity = identityOfCard(card);
    const match = findDuplicate(identity, known);
    known.push(identity);
    return { id: uuid(), card, match };
  });
}

function addressText({ lines, city, region, postcode, country }: Address): string {
  const land = country && new Intl.DisplayNames(locale.peek(), { type: 'region' }).of(country);
  return [...lines, city, region, postcode, land].filter(Boolean).join(', ');
}

function birthdayText(monthAndDay: string): string {
  const format = new Intl.DateTimeFormat(locale.peek(), {
    day: 'numeric',
    month: 'long',
    timeZone: 'UTC',
  });
  return format.format(new Date(`2000-${monthAndDay}`));
}

export interface ContactInput {
  type: 'contacts.person' | 'contacts.company';
  fields: Record<string, FieldValue>;
  notes: string;
}

/** A record holds one of each, so what is left over goes into the notes and is not lost. */
export function contactOf(card: Card): ContactInput {
  const { isCompany, aliases, company, jobTitle, birthDate, birthday } = card;
  const [phone, ...phones] = card.phones;
  const [email, ...emails] = card.emails;
  const [website, ...websites] = card.websites;
  const [address, ...addresses] = card.addresses;
  const personal = { company, jobTitle, birthDate };
  const values = { phone, email, website, address, ...(!isCompany && personal) };
  const extra = [
    ...phones.map((value) => t('extraPhone', { value })),
    ...emails.map((value) => t('extraEmail', { value })),
    ...websites.map((value) => t('extraWebsite', { value })),
    ...addresses.map((value) => t('extraAddress', { value: addressText(value) })),
    ...(isCompany && jobTitle ? [t('extraJob', { value: jobTitle })] : []),
    ...(birthday ? [t('extraBirthDate', { value: birthdayText(birthday) })] : []),
    ...(isCompany && birthDate ? [t('extraBirthDate', { value: birthDate })] : []),
  ].join('\n');
  return {
    type: isCompany ? 'contacts.company' : 'contacts.person',
    fields: {
      ...Object.fromEntries(
        Object.entries(values).filter((entry): entry is [string, string | Address] =>
          Boolean(entry[1]),
        ),
      ),
      ...(aliases.length > 0 && { aliases }),
    },
    notes: [card.notes, extra].filter(Boolean).join('\n\n'),
  };
}

async function importOne(v: OpenVault, { id, card }: Draft): Promise<void> {
  const { type, fields, notes } = contactOf(card);
  await createPage(v, { id, type, title: card.name, fields });
  if (notes) await editPage(v, id, (e) => e.notes(notes));
}

/**
 * Tells about each contact as soon as it is in, and gives what stopped the others. One that fails
 * does not keep the rest from coming in.
 */
export async function importDrafts(
  v: OpenVault,
  drafts: readonly Draft[],
  o: { signal: AbortSignal; onDone: (id: string) => void },
): Promise<unknown[]> {
  const limit = createLimit(AT_ONCE);
  const results = await Promise.allSettled(
    drafts.map((draft) =>
      limit(async () => {
        await importOne(v, draft);
        o.onDone(draft.id);
      }, o.signal),
    ),
  );
  if (o.signal.aborted) return [];
  return results.flatMap((result) => (result.status === 'rejected' ? [result.reason] : []));
}
