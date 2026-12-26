import { lexer, walkTokens } from 'marked';
import type { MarkedToken, Token, Tokens } from 'marked';
import { decodeEntities } from './entities.ts';

/** No extension is in use, so the generic tokens never occur. */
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

export function safeLink(href: string): string | null {
  const address = decodeEntities(href).trim();
  return SAFE.test(address) && URL.canParse(address) ? address : null;
}

export function withoutLinks(tokens: readonly MarkedToken[]): readonly MarkedToken[] {
  void walkTokens([...tokens], (token) => {
    if (token.type === 'link') (token as Tokens.Link).href = '';
  });
  return tokens;
}

export const taskMark = (checked: boolean) => (checked ? '[x] ' : '[ ] ');

/** Screen readers go by the levels of headings, so these start at 1 and leave none out. */
export function withoutGaps(tokens: readonly MarkedToken[]): readonly MarkedToken[] {
  const above: number[] = [];
  void walkTokens([...tokens], (token) => {
    if (token.type !== 'heading') return;
    const heading = token as Tokens.Heading;
    while ((above.at(-1) ?? 0) >= heading.depth) above.pop();
    above.push(heading.depth);
    heading.depth = above.length;
  });
  return tokens;
}
