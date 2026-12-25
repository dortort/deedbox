import type { GmailPart } from '../google/gmail.ts';
import type { GmailSettings } from '../vault/formats.ts';

export type SenderList = GmailSettings['list'];

const LOCAL = /^[a-z0-9.!#$%&'*+/=?^_`{|}~-]+$/;
const DOMAIN = /^(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z](?:[a-z0-9-]*[a-z0-9])?$/;
const RECIPIENTS = ['delivered-to', 'x-original-to', 'to', 'cc'];

/** As mail carries it, where a name in another alphabet is written as xn--. Null when it is none. */
function domainOf(text: string): string | null {
  // What an address of a web page would take for something else, such as a port or a path.
  if (/[\s/\\:?#@[\]%]/.test(text)) return null;
  const url = `https://${text}/`;
  const host = URL.canParse(url) ? new URL(url).hostname : '';
  return DOMAIN.test(host) ? host : null;
}

/** In one spelling. For Gmail, dots before the @ mean nothing and there are two domains. */
export function addressOf(text: string): string | null {
  const at = text.lastIndexOf('@');
  const local = text.slice(0, at).trim().toLowerCase();
  const domain = domainOf(text.slice(at + 1).trim());
  if (at < 1 || !LOCAL.test(local) || domain === null) return null;
  if (domain !== 'gmail.com' && domain !== 'googlemail.com') return `${local}@${domain}`;
  const [name = '', ...tag] = local.split('+');
  return `${[name.replaceAll('.', ''), ...tag].join('+')}@gmail.com`;
}

/** The form that is stored: an address, a domain, or `*.` and a domain. Null when it is none. */
export function normaliseRule(text: string): string | null {
  const rule = text.trim().toLowerCase();
  const wild = /^(?:\*@)?\*\.(.+)$/.exec(rule)?.[1];
  if (wild !== undefined) {
    const domain = domainOf(wild);
    return domain && `*.${domain}`;
  }
  const bare = rule.replace(/^\*?@/, '');
  if (!bare.includes('@')) return domainOf(bare);
  const at = bare.lastIndexOf('@');
  const domain = domainOf(bare.slice(at + 1));
  return addressOf(bare) && domain && `${bare.slice(0, at)}@${domain}`;
}

/** The domain of a rule, with whether it covers everything below as well. */
export function domainOfRule(rule: string): { domain: string; isWild: boolean } {
  const isWild = rule.startsWith('*.');
  return { domain: isWild ? rule.slice(2) : rule.slice(rule.lastIndexOf('@') + 1), isWild };
}

function covers(rule: string, sender: string): boolean {
  if (rule.includes('@')) return addressOf(rule) === sender;
  const { domain, isWild } = domainOfRule(rule);
  const from = sender.slice(sender.lastIndexOf('@') + 1);
  // Both domains of Gmail are one here, as in the address of the sender.
  const own = domain === 'googlemail.com' ? 'gmail.com' : domain;
  return from === own || (isWild && from.endsWith(`.${own}`));
}

/**
 * The addresses of a header. Whoever writes a mail chooses the name in it, which may look like
 * another address, so quoted text and comments go first and what stands in < > counts.
 */
function addressesIn(header: string): string[] {
  const plain = header.replace(/"(?:\\.|[^"\\])*"/g, ' ').replace(/\([^()]*\)/g, ' ');
  return plain.split(',').flatMap((one) => {
    const inside = /<([^<>]*)>\s*$/.exec(one)?.[1] ?? one;
    return addressOf(inside.trim()) ?? [];
  });
}

function headersOf(payload: GmailPart | undefined, name: string): string[] {
  return (payload?.headers ?? [])
    .filter((header) => header.name.toLowerCase() === name)
    .map(({ value }) => value);
}

export const headerOf = (payload: GmailPart | undefined, name: string): string =>
  headersOf(payload, name)[0] ?? '';

/** Whether a mail is one to import. A block wins, also over the email-in address. */
export function isWanted(
  payload: GmailPart | undefined,
  { list, account, alias }: { list: SenderList; account: string; alias: string },
): boolean {
  const senders = headersOf(payload, 'from').flatMap(addressesIn);
  const [sender] = senders;
  // Mail has one sender. With more of them nobody can tell which one a rule is about.
  if (sender === undefined || senders.length > 1) return false;
  const isListed = list.senders.some((rule) => covers(rule, sender));
  if (list.mode === 'block' && isListed) return false;
  const recipients = RECIPIENTS.flatMap((name) => headersOf(payload, name)).flatMap(addressesIn);
  if (recipients.includes(addressOf(alias) ?? '')) return true;
  // Gmail finds sent mail too, and nobody means to block themselves.
  return list.mode === 'allow' ? isListed : sender !== addressOf(account);
}
