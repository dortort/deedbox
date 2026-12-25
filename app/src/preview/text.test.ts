import { describe, expect, it } from 'vitest';
import { boxesOf, findQuote, joinLines, readingOrder } from './text.ts';
import type { TextBox } from './text.ts';

const HEIGHT = 10;

function box(text: string, left: number, top: number, o: Partial<TextBox> = {}): TextBox {
  const right = left + text.length * 5;
  return {
    text,
    item: 0,
    left,
    right,
    top,
    bottom: top + HEIGHT,
    turns: 0,
    isRightToLeft: false,
    ...o,
  };
}

const read = (boxes: TextBox[]) =>
  readingOrder(boxes).map((line) => line.map(({ text }) => text).join('|'));

describe('readingOrder', () => {
  it('puts a value beside its label when the file has all labels first', () => {
    const boxes = [
      box('Policy number', 60, 100),
      box('Excess', 60, 120),
      box('HX-20481', 300, 101),
      box('250 GBP', 300, 121),
    ];
    expect(read(boxes)).toEqual(['Policy number|HX-20481', 'Excess|250 GBP']);
  });

  it('reads columns of running text one after the other, between what spans them', () => {
    const prose = (name: string, n: number) => `${name} column, line ${n} of the text`;
    const rows = [0, 1, 2, 3].flatMap((n) => [
      box(prose('Left', n), 60, 140 + n * 14),
      // Half a line lower, as when the columns do not share their baselines.
      box(prose('Right', n), 320, 147 + n * 14),
    ]);
    const heading = box('A heading that is wider than either of the two columns below', 60, 100);
    const footer = box('A footer that is wider than either of the two columns above it', 60, 260);
    expect(read([footer, ...rows, heading])).toEqual([
      heading.text,
      ...[0, 1, 2, 3].map((n) => prose('Left', n)),
      ...[0, 1, 2, 3].map((n) => prose('Right', n)),
      footer.text,
    ]);
  });

  it('reads a table across, also a long one', () => {
    const rows = [0, 1, 2, 3, 4].flatMap((n) => [
      box(`Buildings insurance for the address ${n}`, 60, 100 + n * 14),
      box(`${n}18.40`, 400, 100 + n * 14),
    ]);
    expect(read(rows)[4]).toBe('Buildings insurance for the address 4|418.40');
  });

  it('comes to an end on a page of thousands of scattered letters', () => {
    // Counted, because a clock also measures how busy the machine is. It takes 3 million looks, and
    // would take over 100 million if the search for columns did not give up.
    const most = 4_000_000;
    let looks = 0;
    // As a chart or a map has them. Always the same, without looking like a grid.
    class Letter implements TextBox {
      item: number;
      text = 'x';
      left: number;
      top: number;
      bottom: number;
      turns = 0;
      isRightToLeft = false;
      constructor(i: number) {
        this.item = i;
        this.left = (i * 7919) % 60_000;
        this.top = (i % 100) * 20;
        this.bottom = this.top + HEIGHT;
      }
      get right() {
        looks += 1;
        if (looks > most) throw new Error('the letters are looked at too often');
        return this.left + 5;
      }
    }
    const boxes = Array.from({ length: 8000 }, (_, i) => new Letter(i));
    // A quote of the whole page goes through the reading order, and has a part for each letter.
    expect(findQuote(boxes, 'x'.repeat(8000))).toHaveLength(8000);
  });

  it('reads a line of Hebrew from the right', () => {
    const o = { isRightToLeft: true };
    expect(read([box('ראשון', 200, 0, o), box('שני', 100, 0, o)])).toEqual(['ראשון|שני']);
  });

  it('puts text that stands sideways after the rest', () => {
    const margin = box('Form 12', 5, 0, { turns: 3 });
    expect(read([margin, box('Certificate of birth', 60, 100)])).toEqual([
      'Certificate of birth',
      'Form 12',
    ]);
  });
});

describe('boxesOf', () => {
  const item = (str: string, transform: number[]) => ({
    str,
    transform,
    width: 40,
    height: 12,
    dir: 'ltr',
    fontName: 'F1',
    hasEOL: false,
  });
  /** Of an A4 page that is not turned: only the direction of y changes. */
  const upright = [1, 0, 0, -1, 0, 842];

  it('counts every text item, but gives no box to an empty one', () => {
    const items = [
      { type: 'beginMarkedContent', id: '', tag: 'P' },
      item('Policy', [12, 0, 0, 12, 100, 742]),
      item(' ', [12, 0, 0, 12, 140, 742]),
      item('number', [12, 0, 0, 12, 144, 742]),
    ];
    const boxes = boxesOf({ items }, upright);
    expect(boxes.map(({ text, item: at }) => [text, at])).toEqual([
      ['Policy', 0],
      ['number', 2],
    ]);
    expect(boxes[0]).toMatchObject({ left: 100, right: 140, top: 88, bottom: 100, turns: 0 });
  });

  it.each([
    ['to the right', [0, -12, 12, 0], 1],
    ['upside down', [-12, 0, 0, -12], 2],
    ['to the left', [0, 12, -12, 0], 3],
  ])('turns text that stands %s upright, with its lines in order', (_, turn, turns) => {
    const [a = 0, b = 0, c = 0, d = 0] = turn;
    // The second line is 20 units below the first, as the reader of the text sees it.
    const items = [
      item('second', [...turn, 300 - (c / 12) * 20, 400 - (d / 12) * 20]),
      item('first', [...turn, 300, 400]),
      item('word', [...turn, 300 + (a / 12) * 50, 400 + (b / 12) * 50]),
    ];
    const boxes = boxesOf({ items }, upright);
    expect(boxes.every((found) => found.turns === turns)).toBe(true);
    expect(read(boxes)).toEqual(['first|word', 'second']);
  });
});

it('joinLines makes cut words whole, and leaves other hyphens alone', () => {
  expect(joinLines(['Escape of wa-', 'ter and dam\u00ADage ', '', ' Section 4-', 'b'])).toBe(
    'Escape of water and damage\nSection 4-\nb',
  );
  expect(joinLines(['Smith-', 'Jones', 'exten\u00AD', 'sion'])).toBe('Smith-\nJones\nextension');
});

describe('findQuote', () => {
  const page = [
    box('Policy', 60, 100, { item: 0 }),
    box('number:', 95, 100, { item: 2 }),
    box('HX-20481.', 150, 100, { item: 5 }),
    box('Escape of wa-', 60, 120, { item: 6 }),
    box('ter is covered', 60, 134, { item: 7 }),
  ];
  const found = (quote: string) =>
    findQuote(page, quote).map(({ item, from, to }) =>
      page.find((b) => b.item === item)?.text.slice(from, to),
    );

  it('finds it across items, whatever the white space and the capitals', () => {
    expect(found('policy  NUMBER:\nHX-20481')).toEqual(['Policy', 'number', 'HX-20481']);
    expect(found('umber:HX')).toEqual(['umber', 'HX']);
  });

  it('finds a word that the text has whole and the page has cut', () => {
    expect(found('escape of water')).toEqual(['Escape of wa', 'ter']);
  });

  it('gives nothing for a quote that is not there, or has no letters', () => {
    expect(found('HX-20482')).toEqual([]);
    expect(found(' - ')).toEqual([]);
  });

  it('keeps its place after letters that fold into more, or lie outside the basic plane', () => {
    const odd = [box('ﬁ𝐀𠀀 Rivers', 0, 0, { item: 3 })];
    expect(findQuote(odd, 'rivers')).toEqual([{ item: 3, from: 6, to: 12 }]);
  });
});
