import { describe, expect, it } from 'vitest';
import type { GmailPart } from '../google/gmail.ts';
import { isPdf, nameOf, pdfParts } from './parts.ts';

const pdf = (partId: string, extra: GmailPart = {}): GmailPart => ({
  partId,
  mimeType: 'application/pdf',
  filename: `${partId}.pdf`,
  body: { attachmentId: `a${partId}` },
  ...extra,
});

describe('pdfParts', () => {
  it('walks the whole mail, forwarded ones included', () => {
    const payload: GmailPart = {
      partId: '',
      mimeType: 'multipart/mixed',
      parts: [
        {
          partId: '0',
          mimeType: 'multipart/alternative',
          parts: [{ partId: '0.0', mimeType: 'text/plain', filename: '' }],
        },
        pdf('1'),
        pdf('2', { mimeType: 'application/octet-stream', filename: 'SCAN.PDF' }),
        pdf('3', { filename: '' }),
        pdf('4', { mimeType: 'image/png', filename: 'logo.png' }),
        { partId: '5', mimeType: 'message/rfc822', filename: 'fwd.pdf', parts: [pdf('5.1')] },
      ],
    };
    expect(pdfParts(payload).map(({ partId }) => partId)).toEqual(['1', '2', '3', '5.1']);
  });

  it('finds the one of a mail that is nothing but a PDF', () => {
    expect(pdfParts(pdf('')).map(({ partId }) => partId)).toEqual(['']);
    expect(pdfParts(undefined)).toEqual([]);
  });
});

it('isPdf looks at the content', () => {
  const bytes = (text: string) => new TextEncoder().encode(text);
  expect(isPdf(bytes('%PDF-1.7 …'))).toBe(true);
  expect(isPdf(bytes(`${'\n'.repeat(1000)}%PDF-1.4`))).toBe(true);
  expect(isPdf(bytes(`${' '.repeat(1024)}%PDF-1.4`))).toBe(false);
  expect(isPdf(bytes('<html>%PDF'))).toBe(false);
  expect(isPdf(bytes(''))).toBe(false);
});

it.each([
  ['Bill 5.pdf', 'Your bill', 'Bill 5.pdf'],
  ['SCAN.PDF', '', 'SCAN.pdf'],
  ['invoice', '', 'invoice.pdf'],
  ['', 'Re: your bill', 'Re  your bill.pdf'],
  [undefined, ' ', 'Attachment.pdf'],
  ['../../etc/passwd.pdf', '', '.. .. etc passwd.pdf'],
  ['bill\u202Efdp.exe', '', 'billfdp.exe.pdf'],
  [`${'é'.repeat(300)}.pdf`, '', `${'é'.repeat(150)}.pdf`],
])('nameOf %j', (filename, subject, name) => {
  expect(nameOf(filename, subject, 'Attachment')).toBe(name);
});
