import { expect, it, vi } from 'vitest';
import { readPdf } from '../../../test/pdf.ts';
import { renderPdf } from '../../pdf/render.ts';
import { groupsOf, newCode, readCode } from '../../vault/fieldLockCode.ts';
import { sheetDoc } from './sheet.ts';

vi.mock('../../pdf/fonts.ts', () => import('../../../test/pdf.ts'));
vi.mock('../../pdf/draw.ts', () => import('../../../test/pdf.ts'));

it('has all that somebody needs on one page', async () => {
  const code = await newCode();
  const doc = sheetDoc({
    household: 'Rivers household',
    code,
    app: 'https://vault.example/app/#/',
    madeAt: '2027-03-01T09:00:00.000Z',
  });
  expect(doc.blocks).toContainEqual(expect.objectContaining({ kind: 'qr', value: code }));

  const { pages } = await readPdf(await renderPdf(doc, new AbortController().signal));
  expect(pages).toHaveLength(1);
  const text = pages[0]?.text ?? '';
  expect(text).toContain('Rivers household');
  expect(text).toContain('Open Deedbox at vault.example/app');
  const groups = Array.from(text.matchAll(/\d\.\s+([0-9A-Z]{4})\b/g), ([, group]) => group);
  expect(groups).toEqual(groupsOf(code));
  await expect(readCode(groups.join(' '))).resolves.toBeInstanceOf(Uint8Array);
});
