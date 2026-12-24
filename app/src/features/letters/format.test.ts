import { expect, it } from 'vitest';
import { formatText } from './format.ts';
import type { Format } from './format.ts';

/** `[` and `]` stand for the ends of the selection, `|` for both. */
function run(marked: string, format: Format): string {
  const text = marked.replaceAll(/[[\]|]/g, '');
  const start = marked.search(/[[|]/);
  const end = marked.includes('|') ? start : marked.indexOf(']') - 1;
  const edit = formatText(text, start, end, format);
  const after = text.slice(0, edit.from) + edit.text + text.slice(edit.to);
  const [a, b] = edit.select;
  if (a === b) return `${after.slice(0, a)}|${after.slice(a)}`;
  return `${after.slice(0, a)}<${after.slice(a, b)}>${after.slice(b)}`;
}

it.each<[Format, string, string]>([
  ['bold', 'my [dear] friend', 'my **<dear>** friend'],
  ['bold', 'my [ dear ] friend', 'my  **<dear>**  friend'],
  ['bold', 'my **[dear]** friend', 'my <dear> friend'],
  ['bold', 'my *[dear]* friend', 'my ***<dear>*** friend'],
  ['bold', 'my |', 'my **|**'],
  ['italic', '[dear]', '*<dear>*'],
  ['italic', '*[dear]*', '<dear>'],
  ['italic', '**[dear]**', '***<dear>***'],
  ['italic', '***[dear]***', '**<dear>**'],
  ['heading', 'one\ntw|o\nthree', 'one\n## two|\nthree'],
  ['heading', '## tw|o', 'two|'],
  ['bullets', 'a\n[b\nc\n]d', 'a\n<- b\n- c>\nd'],
  ['bullets', '[- a\n- b]', '<a\nb>'],
  ['bullets', '[1. a\n2. b]', '<- a\n- b>'],
  ['numbers', '[a\nb]', '<1. a\n2. b>'],
  ['numbers', '|', '1. |'],
])('%s: %s', (format, before, after) => {
  expect(run(before, format)).toBe(after);
});

it('makes a link, and selects what is still to be typed', () => {
  expect(formatText('see it', 4, 6, 'link')).toEqual({
    from: 4,
    to: 6,
    text: '[it](https://)',
    select: [9, 17],
  });
  expect(formatText('', 0, 0, 'link')).toMatchObject({ text: '[](https://)', select: [1, 1] });
});
