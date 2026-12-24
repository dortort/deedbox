export interface SamplePage {
  title: string;
  lines: string[];
}

export interface PdfPage {
  /** Drawing instructions. /F1 is Helvetica, /F2 is bold, and /Scan is the picture. */
  content: string;
  /** Quarter turns that a viewer has to give the page, in degrees. */
  rotate?: 90 | 180 | 270;
  scan?: { jpeg: Uint8Array; width: number; height: number };
}

const escaped = (text: string) => text.replace(/[\\()]/g, '\\$&');

/** One PDF instruction that writes ASCII text at a place counted from the bottom left. */
export const textAt = (x: number, y: number, text: string, size = 12) =>
  `BT /F1 ${size} Tf ${x} ${y} Td (${escaped(text)}) Tj ET`;

const binary = (bytes: Uint8Array) => Array.from(bytes, (b) => String.fromCharCode(b)).join('');

/** A PDF with one sheet of A4 for each entry. */
export function drawnPdf(pages: readonly PdfPage[]): Uint8Array<ArrayBuffer> {
  const objects: string[] = [];
  const add = (body: string) => objects.push(body);
  const stream = (entries: string, body: string) =>
    add(`<< ${entries}/Length ${body.length} >>\nstream\n${body}\nendstream`);
  const kids = pages.map((_, i) => `${5 + i * 3} 0 R`).join(' ');
  add('<< /Type /Catalog /Pages 2 0 R >>');
  add(`<< /Type /Pages /Kids [${kids}] /Count ${pages.length} >>`);
  add('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>');
  add('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>');
  for (const [i, { content, rotate = 0, scan }] of pages.entries()) {
    add(
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Rotate ${rotate} ` +
        `/Contents ${6 + i * 3} 0 R /Resources << /Font << /F1 3 0 R /F2 4 0 R >> ` +
        `/XObject << /Scan ${7 + i * 3} 0 R >> >> >>`,
    );
    stream('', content);
    if (scan) {
      stream(
        `/Type /XObject /Subtype /Image /Width ${scan.width} /Height ${scan.height} ` +
          '/ColorSpace /DeviceGray /BitsPerComponent 8 /Filter /DCTDecode ',
        binary(scan.jpeg),
      );
    } else add('null');
  }

  let file = '%PDF-1.4\n';
  const offsets = objects.map((body, i) => {
    const at = file.length;
    file += `${i + 1} 0 obj\n${body}\nendobj\n`;
    return at;
  });
  const start = file.length;
  file += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (const at of offsets) file += `${String(at).padStart(10, '0')} 00000 n \n`;
  file += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${start}\n%%EOF\n`;
  return Uint8Array.from(file, (letter) => letter.charCodeAt(0));
}

/** A letter-like PDF of plain ASCII text. */
export function samplePdf(pages: readonly SamplePage[]): Uint8Array<ArrayBuffer> {
  return drawnPdf(
    pages.map(({ title, lines }) => ({
      content: [
        `BT /F2 22 Tf 64 752 Td (${escaped(title)}) Tj ET`,
        '0.8 0.85 0.82 RG 64 734 m 531 734 l S',
        'BT /F1 12 Tf 20 TL 64 704 Td',
        ...lines.map((line) => `(${escaped(line)}) Tj T*`),
        'ET',
      ].join('\n'),
    })),
  );
}

/** What a scanner makes: pictures of pages without any text. The pictures are grey JPEGs. */
export function scannedPdf(
  scans: readonly NonNullable<PdfPage['scan']>[],
): Uint8Array<ArrayBuffer> {
  return drawnPdf(scans.map((scan) => ({ content: 'q 595 0 0 842 0 0 cm /Scan Do Q', scan })));
}
