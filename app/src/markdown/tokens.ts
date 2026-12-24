import { lexer } from 'marked';
import type { MarkedToken, Token } from 'marked';
import { decodeEntities } from './entities.ts';

/** What the lexer finds. No extension is in use, so the generic tokens never occur. */
export function tokensOf(markdown: string): readonly MarkedToken[] {
  // Somebody who writes a letter expects a new line where they started one.
  return known(lexer(markdown, { gfm: true, breaks: true }));
}

export function known(tokens: readonly Token[]): readonly MarkedToken[] {
  return tokens as readonly MarkedToken[];
}

/** The lexer leaves entities as they were written. */
export function plainText(token: { text: string }): string {
  return decodeEntities(token.text);
}

const SAFE = /^(https?|mailto|tel):/i;

/** Null for an address that a document must not lead to. Then only its text is shown. */
export function safeLink(href: string): string | null {
  const address = decodeEntities(href).trim();
  return SAFE.test(address) && URL.canParse(address) ? address : null;
}

export const taskMark = (checked: boolean) => (checked ? '[x] ' : '[ ] ');
