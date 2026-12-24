import type { MarkedToken, Token } from 'marked';
import type { PdfBlock, PdfRun } from '../pdf/doc.ts';
import { known, plainText, safeLink, taskMark, tokensOf } from './tokens.ts';

type Style = Omit<PdfRun, 'text'>;

function runsOf(tokens: readonly Token[], style: Style = {}): PdfRun[] {
  return known(tokens).flatMap((token) => runs(token, style));
}

function runs(token: MarkedToken, style: Style): PdfRun[] {
  switch (token.type) {
    case 'strong':
      return runsOf(token.tokens, { ...style, bold: true });
    case 'em':
      return runsOf(token.tokens, { ...style, italic: true });
    case 'link': {
      const link = safeLink(token.href);
      return runsOf(token.tokens, link === null ? style : { ...style, link });
    }
    case 'br':
      return [{ text: '\n', ...style }];
    case 'checkbox':
      return [{ text: taskMark(token.checked), ...style }];
    case 'image':
      return [{ text: plainText(token), ...style }];
    case 'text':
      return token.tokens ? runsOf(token.tokens, style) : [{ text: plainText(token), ...style }];
    case 'codespan':
    case 'escape':
    case 'html':
    case 'code':
      return [{ text: token.text.trimEnd(), ...style }];
    case 'heading':
      return runsOf(token.tokens, { ...style, bold: true });
    case 'del':
    case 'paragraph':
      return runsOf(token.tokens, style);
    case 'blockquote':
      return lines(token.tokens, { ...style, italic: true });
    case 'list':
      return token.items.flatMap((item, i) => {
        const mark = token.ordered ? `${Number(token.start) + i}. ` : '– ';
        return [
          ...(i === 0 ? [] : [{ text: '\n', ...style }]),
          { text: mark, ...style },
          ...lines(item.tokens, style),
        ];
      });
    case 'table':
      return [token.header, ...token.rows].flatMap((row, i) => [
        ...(i === 0 ? [] : [{ text: '\n', ...style }]),
        ...row.flatMap((cell, j) => [
          ...(j === 0 ? [] : [{ text: ' | ', ...style }]),
          ...runsOf(cell.tokens, style),
        ]),
      ]);
    case 'def':
    case 'hr':
    case 'list_item':
    case 'space':
      return [];
  }
}

/** Puts what stands below one another in a list item or a quotation on lines of its own. */
function lines(tokens: readonly Token[], style: Style): PdfRun[] {
  return known(tokens).reduce<PdfRun[]>((before, token, i, all) => {
    const own = runs(token, style);
    if (own.length === 0) return before;
    const isNewLine = before.length > 0 && all[i - 1]?.type !== 'checkbox';
    return [...before, ...(isNewLine ? [{ text: '\n', ...style }] : []), ...own];
  }, []);
}

const joined = (tokens: readonly Token[]) =>
  runsOf(tokens)
    .map(({ text }) => text)
    .join('')
    .replaceAll('\n', ' ');

function blockOf(token: MarkedToken): PdfBlock[] {
  if (token.type === 'heading') {
    const level = Math.min(token.depth, 3) as 1 | 2 | 3;
    return [{ kind: 'heading', level, text: joined(token.tokens) }];
  }
  if (token.type === 'list') {
    const { ordered, start } = token;
    const items = token.items.map((item) => lines(item.tokens, {}));
    return [
      { kind: 'list', ordered, ...(ordered && start !== 1 && { start: Number(start) }), items },
    ];
  }
  if (token.type === 'table') {
    const header = token.header.map((cell) => joined(cell.tokens));
    const rows = token.rows.map((row) => row.map((cell) => runsOf(cell.tokens)));
    return [{ kind: 'table', header, rows }];
  }
  if (token.type === 'blockquote') {
    return known(token.tokens).flatMap((inside) => paragraph(runs(inside, { italic: true })));
  }
  return paragraph(token.type === 'hr' ? [{ text: '* * *' }] : runs(token, {}));
}

function paragraph(own: PdfRun[]): PdfBlock[] {
  return own.length === 0 ? [] : [{ kind: 'paragraph', runs: own }];
}

/** The same document that `<Markdown>` shows, for `renderPdf`. */
export function markdownBlocks(markdown: string): PdfBlock[] {
  return tokensOf(markdown).flatMap(blockOf);
}
