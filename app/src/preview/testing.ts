export interface SamplePage {
  title: string;
  lines: string[];
}

const escaped = (text: string) => text.replace(/[\\()]/g, '\\$&');

/** A letter-like PDF of plain ASCII text, one sheet of A4 for each entry. */
export function samplePdf(pages: readonly SamplePage[]): Uint8Array<ArrayBuffer> {
  const objects: string[] = [];
  const add = (body: string) => objects.push(body);
  const kids = pages.map((_, i) => `${5 + i * 2} 0 R`).join(' ');
  add('<< /Type /Catalog /Pages 2 0 R >>');
  add(`<< /Type /Pages /Kids [${kids}] /Count ${pages.length} >>`);
  add('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>');
  add('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>');
  for (const [i, { title, lines }] of pages.entries()) {
    const text = [
      `BT /F2 22 Tf 64 752 Td (${escaped(title)}) Tj ET`,
      '0.8 0.85 0.82 RG 64 734 m 531 734 l S',
      'BT /F1 12 Tf 20 TL 64 704 Td',
      ...lines.map((line) => `(${escaped(line)}) Tj T*`),
      'ET',
    ].join('\n');
    add(
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents ${6 + i * 2} 0 R ` +
        '/Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> >>',
    );
    add(`<< /Length ${text.length} >>\nstream\n${text}\nendstream`);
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
  return new TextEncoder().encode(file);
}
