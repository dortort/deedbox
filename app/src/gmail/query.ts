import { domainOfRule, normaliseRule } from './match.ts';
import type { SenderList } from './match.ts';

/** What reads as one word in Gmail's search and as nothing else. */
const PLAIN = /^[a-z0-9._+@-]+$/;
/** A longer search is left to the browser, because the whole of it travels in one address. */
const MAX_SENDERS = 2000;

const seconds = (ms: number) => Math.floor(ms / 1000);

/** The words that find at least the mail a rule is about. `isWanted` then decides. */
function wordsFor(rule: string): string[] {
  const { domain } = domainOfRule(rule);
  // Whoever writes from Gmail may have other dots in the address than the rule has.
  if (domain === 'gmail.com' || domain === 'googlemail.com') {
    return ['from:gmail.com', 'from:googlemail.com'];
  }
  return [`from:${rule.includes('@') && PLAIN.test(rule) ? rule : domain}`];
}

/**
 * A search for mail that may be wanted. Blocks are not part of it: a search for an address also
 * finds longer ones, and mail that was left out by mistake would go unnoticed.
 */
export function searchFor(o: {
  /** In ms. Times and not days, which Gmail would take for those of California. */
  after: number;
  before: number | null;
  list: SenderList;
  alias: string;
}): string {
  const words = ['has:attachment', 'filename:pdf', `after:${seconds(o.after)}`];
  if (o.before !== null) words.push(`before:${seconds(o.before)}`);
  if (o.list.mode === 'allow') {
    // Also checked where it was entered, but the list may come from another version of the app.
    const rules = o.list.senders.flatMap((text) => normaliseRule(text) ?? []);
    const alias = PLAIN.test(o.alias) ? [`to:${o.alias}`, `deliveredto:${o.alias}`] : [];
    const senders = [...new Set([...alias, ...rules.flatMap(wordsFor)])].join(' ');
    if (senders && senders.length <= MAX_SENDERS) words.push(`{${senders}}`);
  }
  return words.join(' ');
}
