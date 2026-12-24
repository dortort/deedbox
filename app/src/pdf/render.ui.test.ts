import { expect, it, vi } from 'vitest';
import { loadPdf, paintPage } from '../preview/pdf.ts';
import { renderPdf } from './render.ts';
import type { PdfRun } from './render.ts';

const render = async (runs: PdfRun[]) => {
  const blocks = [{ kind: 'paragraph' as const, runs }];
  return loadPdf(await renderPdf({ title: 'Letter', blocks }));
};

it('loads its fonts, and tries again when that failed', async () => {
  const failing = vi
    .spyOn(globalThis, 'fetch')
    .mockResolvedValue(new Response('', { status: 404 }));
  await expect(render([{ text: 'x' }])).rejects.toThrow(/did not load/);
  failing.mockRestore();
  const pdf = await render([{ text: 'Dear Lola' }]);
  const { items } = await (await pdf.getPage(1)).getTextContent();
  expect(items.map((item) => ('str' in item ? item.str : '')).join('')).toContain('Dear Lola');
  await pdf.loadingTask.destroy();
});

/** How many dark points stand in the left and in the right half of the top of the page. */
async function inkOf(runs: PdfRun[]): Promise<{ left: number; right: number }> {
  const pdf = await render(runs);
  const { signal } = new AbortController();
  const { canvas } = await paintPage(pdf, 1, { width: 600, density: 1, signal });
  await pdf.loadingTask.destroy();
  const { data } = canvas.getContext('2d')?.getImageData(0, 0, 600, 300) ?? { data: [] };
  const ink = { left: 0, right: 0 };
  for (let i = 0; i < data.length; i += 4) {
    if ((data[i] ?? 255) < 128) ink[(i / 4) % 600 < 300 ? 'left' : 'right'] += 1;
  }
  return ink;
}

it('draws Hebrew from the right', async () => {
  const { left, right } = await inkOf([{ text: 'שלום ' }, { text: 'נועה', bold: true }]);
  expect(right).toBeGreaterThan(50);
  expect(left).toBe(0);
});

it('draws long Chinese text over several lines', async () => {
  const { left, right } = await inkOf([{ text: '我们是一家人。'.repeat(20) }]);
  expect(left).toBeGreaterThan(500);
  expect(right).toBeGreaterThan(300);
});
