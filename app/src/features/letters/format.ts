export type Format = 'bold' | 'italic' | 'heading' | 'bullets' | 'numbers' | 'link';

/** A piece of the text to replace, and what is selected afterwards. */
export interface Edit {
  from: number;
  to: number;
  text: string;
  select: [number, number];
}

const MARKS = { bold: '**', italic: '*' } as const;
const PREFIX = /^(#{1,6} |[-*+] |\d+[.)] )/;

export function formatText(text: string, start: number, end: number, format: Format): Edit {
  if (format === 'bold' || format === 'italic') return mark(text, start, end, MARKS[format]);
  if (format === 'link') return link(text, start, end);
  return lines(text, start, end, format);
}

function mark(text: string, start: number, end: number, sign: string): Edit {
  // Marks only count right beside a word.
  const chosen = text.slice(start, end);
  const from = start + (chosen.length - chosen.trimStart().length);
  const to = Math.max(from, end - (chosen.length - chosen.trimEnd().length));
  const inner = text.slice(from, to);
  const n = sign.length;
  if (countBefore(text, from, sign) && countAfter(text, to, sign)) {
    return { from: from - n, to: to + n, text: inner, select: [from - n, to - n] };
  }
  return { from, to, text: sign + inner + sign, select: [from + n, to + n] };
}

const stars = (found: RegExpExecArray | null) => found?.[0].length ?? 0;
/** One star is slanted, two are strong, and three are both. */
const has = (count: number, sign: string) => (sign === '*' ? count % 2 === 1 : count >= 2);
const countBefore = (text: string, at: number, sign: string) =>
  has(stars(/\*+$/.exec(text.slice(0, at))), sign);
const countAfter = (text: string, at: number, sign: string) =>
  has(stars(/^\*+/.exec(text.slice(at))), sign);

function link(text: string, start: number, end: number): Edit {
  const words = text.slice(start, end);
  const address = 'https://';
  const at = start + words.length + 3;
  return {
    from: start,
    to: end,
    text: `[${words}](${address})`,
    select: words ? [at, at + address.length] : [start + 1, start + 1],
  };
}

function lines(
  text: string,
  start: number,
  end: number,
  format: 'heading' | 'bullets' | 'numbers',
): Edit {
  const from = text.lastIndexOf('\n', start - 1) + 1;
  // A selection that ends at the start of a line does not mean that line.
  const last = end > start && text[end - 1] === '\n' ? end - 1 : end;
  const next = text.indexOf('\n', last);
  const to = next === -1 ? text.length : next;
  const old = text.slice(from, to).split('\n');
  const signOf = (i: number) => ({ heading: '## ', bullets: '- ', numbers: `${i + 1}. ` })[format];
  const isAll = old.every((line, i) => line.startsWith(signOf(i)));
  const changed = old
    .map((line, i) => (isAll ? '' : signOf(i)) + line.replace(PREFIX, ''))
    .join('\n');
  const isPoint = start === end;
  const moved = from + changed.length;
  return { from, to, text: changed, select: isPoint ? [moved, moved] : [from, moved] };
}
