import { describe, expect, it } from 'vitest';
import type { PdfBlock } from '../pdf/doc.ts';
import { markdownBlocks } from './blocks.ts';
import { decodeEntities } from './entities.ts';
import { safeLink } from './tokens.ts';

describe('entities', () => {
  it('become their characters', () => {
    expect(decodeEntities('Tom &amp; Ann &lt;3 &#8364;5 &#x1F33B; &nbsp;&copy;')).toBe(
      'Tom & Ann <3 €5 🌻 \u00a0©',
    );
  });
  it('stay as they are when nobody knows them', () => {
    expect(decodeEntities('AT&T &nosuch; &constructor; &#; fish & chips')).toBe(
      'AT&T &nosuch; &constructor; &#; fish & chips',
    );
  });
  it('are decoded once, and never into half a character', () => {
    expect(decodeEntities('&amp;lt; &#xD800; &#0; &#9999999;')).toBe('&lt; \ufffd \ufffd \ufffd');
  });
});

describe('links', () => {
  it.each(['https://example.com/a?b=1', 'http://example.com', 'mailto:a@b.c', 'tel:+441234'])(
    'lead to %s',
    (href) => expect(safeLink(href)).toBe(href),
  );
  it.each([
    'javascript:alert(1)',
    ' JavaScript:alert(1)',
    'java&#115;cript:alert(1)',
    'data:text/html,x',
    'blob:https://example.com/1',
    '//example.com',
    '/p/1',
    '#top',
    'https://',
    '\u0001https://example.com',
  ])('do not lead to %j', (href) => expect(safeLink(href)).toBeNull());
});

describe('blocks for a PDF', () => {
  const runs = (markdown: string) => {
    const [block] = markdownBlocks(markdown);
    return block?.kind === 'paragraph' ? block.runs : [];
  };

  it.each<[string, string, PdfBlock[]]>([
    [
      'headings, with three levels at most',
      '# One &amp; **all**\n\n##### Deep',
      [
        { kind: 'heading', level: 1, text: 'One & all' },
        { kind: 'heading', level: 3, text: 'Deep' },
      ],
    ],
    [
      'lists, with what is inside an item on lines of its own',
      '3. one\n4. two\n   - three\n   - four\n\n- [x] done\n- [ ] open',
      [
        {
          kind: 'list',
          ordered: true,
          start: 3,
          items: [
            [{ text: 'one' }],
            [
              { text: 'two' },
              { text: '\n' },
              { text: '– ' },
              { text: 'three' },
              { text: '\n' },
              { text: '– ' },
              { text: 'four' },
            ],
          ],
        },
        {
          kind: 'list',
          ordered: false,
          items: [
            [{ text: '[x] ' }, { text: 'done' }],
            [{ text: '[ ] ' }, { text: 'open' }],
          ],
        },
      ],
    ],
    [
      'tables',
      '| a | **b** |\n|---|---|\n| 1 | *2* |',
      [
        {
          kind: 'table',
          header: ['a', 'b'],
          rows: [[[{ text: '1' }], [{ text: '2', italic: true }]]],
        },
      ],
    ],
    [
      'quotations and rules',
      '> She said\n>\n> - yes\n\n---\n\n[a]: https://example.com',
      [
        { kind: 'paragraph', runs: [{ text: 'She said', italic: true }] },
        {
          kind: 'paragraph',
          runs: [
            { text: '– ', italic: true },
            { text: 'yes', italic: true },
          ],
        },
        { kind: 'paragraph', runs: [{ text: '* * *' }] },
      ],
    ],
    [
      'code and tags as they were written',
      '```\na < b\n```\n\n<script>alert(1)</script>',
      [
        { kind: 'paragraph', runs: [{ text: 'a < b' }] },
        { kind: 'paragraph', runs: [{ text: '<script>alert(1)</script>' }] },
      ],
    ],
  ])('%s', (_, markdown, blocks) => expect(markdownBlocks(markdown)).toEqual(blocks));

  it('styles, and a line break where one was typed', () => {
    expect(runs('Dear **my *old* friend**,\n~~no~~ `x&amp;` \\*')).toEqual([
      { text: 'Dear ' },
      { text: 'my ', bold: true },
      { text: 'old', bold: true, italic: true },
      { text: ' friend', bold: true },
      { text: ',' },
      { text: '\n' },
      { text: 'no' },
      { text: ' ' },
      { text: 'x&amp;' },
      { text: ' ' },
      { text: '*' },
    ]);
  });

  it('links where they are safe, and the words of a picture', () => {
    expect(
      runs('[a](https://example.com) [b](javascript:x) ![c &amp; d](https://x.org/p)'),
    ).toEqual([
      { text: 'a', link: 'https://example.com' },
      { text: ' ' },
      { text: 'b' },
      { text: ' ' },
      { text: 'c & d' },
    ]);
  });

  it('a table inside a list keeps its words', () => {
    const [list] = markdownBlocks('- # Costs\n  | a | b |\n  |---|---|\n  | 1 | 2 |\n\n  > note');
    const item = list?.kind === 'list' ? (list.items[0] ?? []) : [];
    expect(item.map(({ text }) => text).join('')).toBe('Costs\na | b\n1 | 2\nnote');
  });
});
