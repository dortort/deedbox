import type { Card } from '../../vcard/card.ts';
import { cardOf } from '../../vcard/card.ts';
import type { Page } from '../../vault/model.ts';
import { nameKey, nameKeysOf } from '../../vault/ops/connectionsMatch.ts';

export type Reason = 'email' | 'phone' | 'name' | 'similar';

export interface Match {
  /** Of the contact that it looks like. */
  name: string;
  reason: Reason;
  /** False for a hint that is too weak to leave the contact out. */
  isLikely: boolean;
}

/** What two contacts are compared by. */
export interface Identity {
  isCompany: boolean;
  name: string;
  names: ReadonlySet<string>;
  emails: ReadonlySet<string>;
  phones: readonly string[];
}

const WEIGHT = { email: 3, name: 3, phone: 2, similar: 1 } as const;
const LIKELY = 3;
/** Shorter ones are extensions and service numbers, which strangers can share. */
const MIN_DIGITS = 7;

function identity(card: Card, names: ReadonlySet<string>): Identity {
  return {
    isCompany: card.isCompany,
    name: card.name,
    names,
    emails: new Set(card.emails.map((email) => email.toLowerCase())),
    phones: card.phones
      .map((phone) => phone.replace(/\D/g, '').replace(/^0+/, ''))
      .filter((digits) => digits.length >= MIN_DIGITS),
  };
}

export function identityOfCard(card: Card): Identity {
  return identity(card, new Set([card.name, ...card.aliases].map(nameKey).filter(Boolean)));
}

/** Null for what is neither a person nor a company. */
export function identityOfPage(page: Page): Identity | null {
  const isContact = ['contacts.person', 'contacts.company', 'family.person'].includes(
    page.type?.id ?? '',
  );
  return isContact ? identity(cardOf(page), nameKeysOf(page)) : null;
}

/** One is often written with the country in front, and the other is not. */
const isSamePhone = (a: string, b: string) => a.endsWith(b) || b.endsWith(a);

function isSimilar(a: string, b: string): boolean {
  const [short = [], long = []] = [a.split(' '), b.split(' ')].toSorted(
    (x, y) => x.length - y.length,
  );
  return short.length > 1 && short.every((word) => long.includes(word));
}

function compare(a: Identity, b: Identity): { score: number; reason: Reason } | null {
  // The people of a company share its name, its switchboard and sometimes its mailbox.
  if (a.isCompany !== b.isCompany) return null;
  const nameReason = [...a.names].some((name) => b.names.has(name))
    ? 'name'
    : [...a.names].some((name) => [...b.names].some((other) => isSimilar(name, other)))
      ? 'similar'
      : null;
  const reasons = [
    ...([...a.emails].some((email) => b.emails.has(email)) ? (['email'] as const) : []),
    ...(nameReason === 'name' ? (['name'] as const) : []),
    ...(a.phones.some((phone) => b.phones.some((other) => isSamePhone(phone, other)))
      ? (['phone'] as const)
      : []),
    ...(nameReason === 'similar' ? (['similar'] as const) : []),
  ];
  const [reason] = reasons;
  if (!reason) return null;
  return { reason, score: reasons.reduce((sum, found) => sum + WEIGHT[found], 0) };
}

/** The contact that it looks most like, with the strongest reason to think so. */
export function findDuplicate(wanted: Identity, known: readonly Identity[]): Match | null {
  let best: { score: number; match: Match } | null = null;
  for (const other of known) {
    const found = compare(wanted, other);
    if (!found || found.score <= (best?.score ?? 0)) continue;
    const isLikely = found.score >= LIKELY;
    best = { score: found.score, match: { name: other.name, reason: found.reason, isLikely } };
  }
  return best?.match ?? null;
}
