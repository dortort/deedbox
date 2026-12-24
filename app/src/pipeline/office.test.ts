import { downloadZip } from 'client-zip';
import { describe, expect, it } from 'vitest';
import { officeKind, officeText } from './office.ts';
import type { OfficeKind } from './office.ts';

const LIMITS = { maxBytes: 1024 ** 2, maxPages: 200, maxChars: 1_000_000 };

/** Stored, not packed. Real files are packed, as in `packed` below. */
const zipped = (files: Record<string, string>) =>
  downloadZip(Object.entries(files).map(([name, input]) => ({ name, input }))).blob();

async function read(kind: OfficeKind, files: Record<string, string>) {
  return (await officeText(await zipped(files), kind, LIMITS)).pages;
}

/** One file, packed the way every office program does it. */
async function packed(name: string, content: string): Promise<Blob> {
  const stream = new Blob([content]).stream().pipeThrough(new CompressionStream('deflate-raw'));
  const body = new Uint8Array(await new Response(stream).arrayBuffer());
  const title = new TextEncoder().encode(name);
  const local = new DataView(new ArrayBuffer(30));
  local.setUint32(0, 0x04034b50, true);
  local.setUint16(8, 8, true);
  local.setUint16(26, title.length, true);
  const entry = new DataView(new ArrayBuffer(46));
  entry.setUint32(0, 0x02014b50, true);
  entry.setUint16(10, 8, true);
  entry.setUint32(20, body.length, true);
  entry.setUint16(28, title.length, true);
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true);
  end.setUint16(10, 1, true);
  end.setUint32(12, 46 + title.length, true);
  end.setUint32(16, 30 + title.length + body.length, true);
  return new Blob([local, title, body, entry, title, end]);
}

const paragraph = (text: string) => `<w:p><w:r><w:t>${text}</w:t></w:r></w:p>`;

describe('a Word document', () => {
  it('gives paragraphs, tables by row, headers once, notes, and nothing that is hidden', async () => {
    const header = paragraph('Acme Insurance');
    const pages = await read('document', {
      'word/header1.xml': header,
      'word/header2.xml': header,
      'word/document.xml': `<?xml version="1.0"?><!-- made by hand --><w:document><w:body>
        <w:p><w:pPr><w:tabs><w:tab w:val="left" w:pos="1 > 0"/></w:tabs></w:pPr>
          <w:r><w:t xml:space="preserve">Dear </w:t></w:r><w:r><w:t>Sam &amp; Ana&#x2019;s</w:t></w:r></w:p>
        <w:p><w:r><w:t>14 Mill Lane</w:t><w:br/><w:t>Ashford</w:t></w:r><w:r><w:delText>gone</w:delText></w:r></w:p>
        <w:p><mc:AlternateContent><mc:Choice><w:t>Seen</w:t></mc:Choice><mc:Fallback><w:t>Twice</w:t></mc:Fallback></mc:AlternateContent></w:p>
        <w:tbl><w:tr><w:tc>${paragraph('Policy')}${paragraph('number')}</w:tc><w:tc>${paragraph('HX-20481')}</w:tc></w:tr></w:tbl>
        <w:p/></w:body></w:document>`,
      'word/footnotes.xml': paragraph('See section 4'),
      'word/footer1.xml': paragraph('Page'),
    });
    expect(pages).toEqual([
      'Acme Insurance\nDear Sam & Ana’s\n14 Mill Lane\nAshford\nSeen\nPolicy number\tHX-20481\nSee section 4\nPage',
    ]);
  });

  it('is unpacked, and stops at the limit', async () => {
    const xml = paragraph('Will of Sam Rivers').repeat(5000);
    const file = await packed('word/document.xml', xml);
    expect(file.size).toBeLessThan(xml.length / 10);
    const whole = await officeText(file, 'document', LIMITS);
    expect(whole.isCut).toBe(false);
    expect(whole.pages[0]?.split('\n')).toHaveLength(5000);
    const cut = await officeText(file, 'document', { ...LIMITS, maxBytes: 1000 });
    expect(cut.isCut).toBe(true);
    expect(cut.pages[0]).toMatch(/^Will of Sam Rivers\n/);
  });
});

it('a presentation gives a page for each slide, in the order of their numbers', async () => {
  const slide = (text: string) => `<p:sld><a:p><a:r><a:t>${text}</a:t></a:r></a:p></p:sld>`;
  const pages = await read('slides', {
    'ppt/presentation.xml': '',
    'ppt/slides/slide10.xml': slide('Ten'),
    'ppt/slides/slide2.xml': slide('Two'),
    'ppt/slides/_rels/slide2.xml.rels': '',
  });
  expect(pages).toEqual(['Two', 'Ten']);
});

it('an OpenDocument text gives its paragraphs and tables, without removed text', async () => {
  const pages = await read('openDocument', {
    'content.xml': `<office:text><text:tracked-changes><text:p>Removed</text:p></text:tracked-changes>
      <text:h>Lease</text:h><text:p>From<text:tab/>1<text:s/>May <text:span>2027</text:span><text:line-break/>Ashford</text:p>
      <table:table-row><table:table-cell><text:p>Rent</text:p></table:table-cell><table:table-cell><text:p>950</text:p></table:table-cell></table:table-row></office:text>`,
  });
  expect(pages).toEqual(['Lease\nFrom 1 May 2027\nAshford\nRent\t950']);
});

describe('a workbook', () => {
  const styles = `<styleSheet><numFmts><numFmt numFmtId="164" formatCode="[Red]d\\ mmm"/><numFmt numFmtId="165" formatCode="&quot;day&quot; 0"/></numFmts>
    <cellStyleXfs><xf numFmtId="14"/></cellStyleXfs>
    <cellXfs><xf numFmtId="0"/><xf numFmtId="14"/><xf numFmtId="164"><alignment/></xf><xf numFmtId="165"/></cellXfs></styleSheet>`;
  const sheet = `<worksheet><row r="1"><c r="A1" t="s"><v>1</v></c><c r="B1" t="s"><v>0</v></c></row>
    <row r="2"><c r="A2" s="1"><v>46478</v></c><c r="B2" s="2"><v>46478.5</v></c><c r="C2" s="3"><v>46478</v></c><c r="D2"><f>A1*2</f><v>318.4</v></c></row>
    <row r="3"><c t="b"><v>1</v></c><c t="inlineStr"><is><t>typed</t></is></c><c t="str" s="1"><v>7</v></c><c s="1"/><c s="1"><v>9e99</v></c></row></worksheet>`;
  const strings = `<sst><si><t>Premium</t></si><si><r><t>Pay</t></r><r><t xml:space="preserve">ment due</t></r><rPh><t>pei</t></rPh></si></sst>`;

  it('gives a page for each sheet, a line for each row, and dates as dates', async () => {
    const pages = await read('workbook', {
      'xl/workbook.xml': '<workbook><workbookPr/></workbook>',
      'xl/sharedStrings.xml': strings,
      'xl/styles.xml': styles,
      'xl/worksheets/sheet1.xml': sheet,
      'xl/worksheets/sheet2.xml':
        '<x:worksheet><x:row><x:c><x:v>2</x:v></x:c></x:row></x:worksheet>',
    });
    expect(pages).toEqual([
      'Payment due\tPremium\n2027-04-01\t2027-04-01\t46478\t318.4\nTRUE\ttyped\t7\t9e99',
      '2',
    ]);
  });

  it('counts days from 1904 where the workbook does', async () => {
    const pages = await read('workbook', {
      'xl/workbook.xml': '<workbook><workbookPr date1904="1"/></workbook>',
      'xl/styles.xml': styles,
      'xl/worksheets/sheet1.xml': '<row><c s="1"><v>45016</v></c></row>',
    });
    expect(pages).toEqual(['2027-04-01']);
  });
});

describe('a file that was made to do harm', () => {
  const MB = 1024 ** 2;
  /** Far more than it takes, and far less than what grows with the square of the length. */
  const inTime = async <T>(work: Promise<T>): Promise<T> => {
    const start = performance.now();
    const result = await work;
    expect(performance.now() - start).toBeLessThan(3000);
    return result;
  };
  const large = { ...LIMITS, maxBytes: 50 * MB };
  const text = async (xml: string) =>
    (await officeText(await zipped({ 'word/document.xml': xml }), 'document', large)).pages[0];

  it.each([
    ['tags that never end', '<a'.repeat(MB / 2)],
    ['quotes that never end', `<a "`.repeat(MB / 4)],
    ['comments that never end', '<!'.repeat(MB / 2)],
    ['a line of spaces', `<w:t>a${' '.repeat(MB)}b</w:t>`],
  ])('is read in time: %s', async (_, xml) => {
    expect(await inTime(text(`${xml}${paragraph('The end')}`))).toMatch(/The end$/);
  });

  it('is read in time: a format of nothing but brackets', async () => {
    const formatCode = '['.repeat(MB / 2);
    const file = await zipped({
      'xl/workbook.xml': '',
      'xl/styles.xml': `<numFmt numFmtId="200" formatCode="${formatCode}"/>`,
      'xl/worksheets/sheet1.xml': '<row><c><v>7</v></c></row>',
    });
    expect((await inTime(officeText(file, 'workbook', large))).pages).toEqual(['7']);
  });

  it('counts what all its parts unpack to, together', async () => {
    const slide = `<a:t>${'word '.repeat(2000)}</a:t>`;
    const slides = Object.fromEntries(
      Array.from({ length: 50 }, (_, i) => [`ppt/slides/slide${i + 1}.xml`, slide]),
    );
    const file = await zipped({ 'ppt/presentation.xml': '', ...slides });
    const { isCut, pages } = await officeText(file, 'slides', {
      ...LIMITS,
      maxBytes: slide.length * 3,
    });
    expect(isCut).toBe(true);
    expect(pages.filter(Boolean)).toHaveLength(3);
  });

  it('stops at the last page and the last character that count', async () => {
    const slide = '<a:t>0123456789</a:t>';
    const slides = Object.fromEntries(
      Array.from({ length: 9 }, (_, i) => [`ppt/slides/slide${i + 1}.xml`, slide]),
    );
    const file = await zipped({ 'ppt/presentation.xml': '', ...slides });
    const few = await officeText(file, 'slides', { ...LIMITS, maxPages: 4 });
    expect([few.pages.length, few.isCut]).toEqual([4, true]);
    const short = await officeText(file, 'slides', { ...LIMITS, maxChars: 25 });
    expect([short.pages.length, short.isCut]).toEqual([3, true]);

    const cells = '<c t="s"><v>0</v></c>'.repeat(20_000);
    const book = await zipped({
      'xl/workbook.xml': '',
      'xl/sharedStrings.xml': `<si><t>${'x'.repeat(100_000)}</t></si>`,
      'xl/worksheets/sheet1.xml': `<row>${cells}</row>`,
    });
    const { isCut, pages } = await inTime(officeText(book, 'workbook', LIMITS));
    expect(isCut).toBe(true);
    expect(pages[0]?.length).toBeLessThan(1_200_000);
  });

  it('is refused when it has more parts than any real one', async () => {
    const parts = Array.from({ length: 10_001 }, (_, i) => [`word/header${i}.xml`, '']);
    const file = await zipped({ 'word/document.xml': '', ...Object.fromEntries(parts) });
    await expect(officeText(file, 'document', LIMITS)).rejects.toMatchObject({
      problem: 'broken',
    });
  });
});

describe('a file that cannot be read', () => {
  const problem = (kind: OfficeKind, file: Blob) =>
    officeText(file, kind, LIMITS).then(
      () => 'none',
      (error: { problem?: string }) => error.problem,
    );
  const utf16 = (text: string) => Uint16Array.from(text, (letter) => letter.charCodeAt(0));
  const container = (name: string) =>
    new Blob([new Uint8Array([0xd0, 0xcf, 0x11, 0xe0, 0, 0, 0, 0]), utf16(name)]);

  it('says that it has a password', async () => {
    expect(await problem('document', container('EncryptedPackage'))).toBe('password');
    const manifest = '<manifest:encryption-data/>';
    const locked = await zipped({ 'content.xml': 'x', 'META-INF/manifest.xml': manifest });
    expect(await problem('openDocument', locked)).toBe('password');
  });

  it('says that it is damaged', async () => {
    expect(await problem('document', container('WordDocument'))).toBe('broken');
    expect(await problem('document', new Blob(['nonsense']))).toBe('broken');
    expect(await problem('document', await zipped({ 'xl/workbook.xml': '' }))).toBe('broken');
    const whole = await packed('word/document.xml', paragraph('Will').repeat(100));
    const bytes = new Uint8Array(await whole.arrayBuffer());
    bytes.fill(0xff, 50, 80);
    expect(await problem('document', new Blob([bytes]))).toBe('broken');
  });
});

it('knows the four formats by their type', () => {
  expect(officeKind('application/vnd.oasis.opendocument.text')).toBe('openDocument');
  expect(officeKind('application/msword')).toBeNull();
  expect(officeKind('constructor')).toBeNull();
});
