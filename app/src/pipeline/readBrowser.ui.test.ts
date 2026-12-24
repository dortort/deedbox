import { downloadZip } from 'client-zip';
import { describe, expect, it, vi } from 'vitest';
import letterUrl from '../../../e2e/fixtures/scans/letter.jpg?url';
import lockedUrl from '../../../e2e/fixtures/scans/locked.pdf?url';
import { samplePdf, scannedPdf } from '../preview/testing.ts';
import { readDocument } from './read.ts';

const PDF = 'application/pdf';
const DOCX = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
const { signal } = new AbortController();

const fixture = async (url: string) => (await fetch(url)).blob();
const problemOf = (error: { problem?: string }) => error.problem;

it('reads pages with text and scanned pages of one PDF', { timeout: 60_000 }, async () => {
  const jpeg = new Uint8Array(await (await fixture(letterUrl)).arrayBuffer());
  const file = new Blob([scannedPdf([{ jpeg, width: 1240, height: 1754 }])]);
  const steps: string[] = [];
  const scanned = await readDocument(file, PDF, {
    signal,
    onProgress: (done, total) => void steps.push(`${done} of ${total}`),
  });
  expect(scanned.pages.map(({ from }) => from)).toEqual(['ocr']);
  expect(scanned.pages[0]?.text).toMatch(/Policy number\s+HM-7731902/);
  expect(steps).toEqual(['1 of 1']);

  const text = new Blob([
    samplePdf([{ title: 'Lease', lines: ['14 Mill Lane, Ashford, from May'] }]),
  ]);
  expect((await readDocument(text, PDF, { signal })).pages).toEqual([
    { n: 1, text: 'Lease\n14 Mill Lane, Ashford, from May', from: 'text' },
  ]);
});

describe('a picture', () => {
  it('is read on a white ground, even when it has none', { timeout: 60_000 }, async () => {
    const canvas = new OffscreenCanvas(900, 200);
    const context = canvas.getContext('2d');
    if (context) context.font = '60px sans-serif';
    context?.fillText('Gate code 4471', 40, 120);
    const { pages } = await readDocument(await canvas.convertToBlob(), 'image/png', { signal });
    expect(pages).toEqual([{ n: 1, text: 'Gate code 4471', from: 'ocr' }]);
  });

  it('that is damaged says so, and one that this browser does not know gives nothing', async () => {
    const file = new Blob(['no picture']);
    const problem = await readDocument(file, 'image/png', { signal }).catch(problemOf);
    expect(problem).toBe('broken');
    expect((await readDocument(file, 'image/heic', { signal })).pages).toEqual([]);
  });
});

it('reads an office file in a worker, and says when it is damaged', async () => {
  const input = '<w:p><w:r><w:t>Will of Sam Rivers</w:t></w:r></w:p>';
  const file = await downloadZip([{ name: 'word/document.xml', input }]).blob();
  expect((await readDocument(file, DOCX, { signal })).pages).toEqual([
    { n: 1, text: 'Will of Sam Rivers', from: 'text' },
  ]);
  const problem = await readDocument(new Blob(['x']), DOCX, { signal }).catch(problemOf);
  expect(problem).toBe('broken');
});

it('gives up on an office file that takes a minute', async () => {
  let isEnded = false;
  class Stuck extends EventTarget {
    postMessage() {}
    terminate() {
      isEnded = true;
    }
  }
  vi.stubGlobal('Worker', Stuck);
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  try {
    const problem = readDocument(new Blob(['x']), DOCX, { signal }).catch(problemOf);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(await problem).toBe('broken');
    expect(isEnded).toBe(true);
  } finally {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  }
});

it('says that a PDF has a password', async () => {
  const problem = await readDocument(await fixture(lockedUrl), PDF, { signal }).catch(problemOf);
  expect(problem).toBe('password');
});
