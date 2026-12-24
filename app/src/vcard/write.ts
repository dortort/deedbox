import type { Card } from './card.ts';

const MAX_BYTES = 75;

function escaped(text: string): string {
  return text.replace(/[\\,;]/g, String.raw`\$&`).replace(/\r\n?|\n/g, String.raw`\n`);
}

/** Lines may be no longer than 75 bytes, and a fold must not fall inside a character. */
function fold(line: string): string {
  const encoder = new TextEncoder();
  let size = 0;
  let folded = '';
  for (const char of line) {
    const bytes = encoder.encode(char).length;
    if (size + bytes > MAX_BYTES) {
      folded += '\r\n ';
      size = 1;
    }
    folded += char;
    size += bytes;
  }
  return folded;
}

/** Address books want a family name. The last word is the best guess there is. */
function structuredName(name: string): string {
  const words = name.trim().split(/\s+/);
  const family = words.length > 1 ? words.pop() : '';
  return `${escaped(family ?? '')};${escaped(words.join(' '))};;;`;
}

/** Version 3.0, which every address book reads. */
export function writeCard(card: Card): string {
  const { isCompany, name, notes } = card;
  const company = isCompany ? name : card.company;
  const lines = [
    'BEGIN:VCARD',
    'VERSION:3.0',
    `FN:${escaped(name)}`,
    `N:${isCompany ? ';;;;' : structuredName(name)}`,
    company && `ORG:${escaped(company)}`,
    isCompany && 'X-ABShowAs:COMPANY',
    card.aliases.length > 0 && `NICKNAME:${card.aliases.map(escaped).join(',')}`,
    card.jobTitle && `TITLE:${escaped(card.jobTitle)}`,
    ...card.phones.map((phone) => `TEL:${escaped(phone)}`),
    ...card.emails.map((email) => `EMAIL;TYPE=INTERNET:${escaped(email)}`),
    ...card.websites.map((url) => `URL:${escaped(url)}`),
    ...card.addresses.map((address) => {
      const parts = [address.lines.join('\n'), address.city, address.region, address.postcode];
      const land =
        address.country && new Intl.DisplayNames('en', { type: 'region' }).of(address.country);
      return `ADR:;;${[...parts, land ?? ''].map(escaped).join(';')}`;
    }),
    card.birthDate && `BDAY:${card.birthDate}`,
    notes && `NOTE:${escaped(notes)}`,
    'END:VCARD',
  ];
  return lines
    .filter((line) => typeof line === 'string' && line !== '')
    .map((line) => `${fold(line as string)}\r\n`)
    .join('');
}
