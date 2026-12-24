import type { ComponentChild } from 'preact';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { page, userEvent } from 'vitest/browser';
import { expectAccessible, mount } from '../../test/ui.tsx';
import { AppContext } from '../app.ts';
import { GoogleError } from '../google/http.ts';
import { filesVault } from '../vault/ops/files.testing.ts';
import { downloadFile, downloadName } from './download.ts';
import { MAX_PREVIEW_BYTES } from './kind.ts';
import { MAX_PRINT_PAGES, printBlob } from './print.ts';
import { Preview } from './Preview.tsx';
import { drawnPdf, samplePdf, textAt } from './testing.ts';

const { app } = filesVault({});
const shown = (node: ComponentChild) => (
  <AppContext.Provider value={app}>{node}</AppContext.Provider>
);
const show = (node: ComponentChild) => mount(shown(node));

const PDF = new Blob(
  [
    samplePdf([
      { title: 'Policy schedule', lines: ['Policy number HX-20481'] },
      { title: 'Cover', lines: ['Buildings (full value)'] },
      { title: 'Claims', lines: [] },
    ]),
  ],
  { type: 'application/pdf' },
);

async function picture(color: string): Promise<Blob> {
  const canvas = new OffscreenCanvas(40, 20);
  const context = canvas.getContext('2d');
  if (context) {
    context.fillStyle = color;
    context.fillRect(0, 0, 40, 20);
  }
  return canvas.convertToBlob({ type: 'image/png' });
}

/** The share of dark pixels, to see that something was drawn. */
function ink(canvas: HTMLCanvasElement): number {
  const { data } = canvas.getContext('2d')?.getImageData(0, 0, canvas.width, canvas.height) ?? {};
  let dark = 0;
  for (let i = 0; i < (data?.length ?? 0); i += 4) if ((data?.[i] ?? 255) < 128) dark += 1;
  return dark / (canvas.width * canvas.height);
}

beforeEach(() => void vi.spyOn(console, 'warn').mockImplementation(() => {}));

describe('a PDF', () => {
  it('is drawn with its words on top, page by page', async () => {
    const root = show(<Preview blob={PDF} />);
    await expect.element(page.getByText('Policy number HX-20481')).toBeInTheDocument();
    const canvas = root.querySelector('canvas');
    expect(canvas && ink(canvas)).toBeGreaterThan(0.0005);
    const words = page.getByText('Policy schedule').element().getBoundingClientRect();
    const sheet = canvas?.getBoundingClientRect();
    expect(words.width / (sheet?.width ?? 1)).toBeGreaterThan(0.2);
    expect(words.top).toBeLessThan((sheet?.top ?? 0) + (sheet?.height ?? 0) * 0.12);

    const previous = page.getByRole('button', { name: 'Previous page' });
    await expect.element(previous).toHaveAttribute('aria-disabled', 'true');
    await userEvent.click(page.getByRole('button', { name: 'Next page' }));
    await expect.element(page.getByText('Buildings (full value)')).toBeInTheDocument();
    await expect.element(page.getByRole('status')).toHaveTextContent('Page 2 of 3');
    await userEvent.selectOptions(page.getByRole('combobox', { name: 'Page' }), '3');
    await expect.element(page.getByText('Claims')).toBeInTheDocument();
    await expect
      .element(page.getByRole('button', { name: 'Next page' }))
      .toHaveAttribute('aria-disabled', 'true');
    await expectAccessible();
  });

  it('opens at the page it is asked for, and at the last one when there are fewer', async () => {
    const root = show(<Preview blob={PDF} page={2} />);
    await expect.element(page.getByText('Buildings (full value)')).toBeInTheDocument();
    mount(shown(<Preview blob={PDF} page={9} />), root);
    await expect.element(page.getByText('Claims')).toBeInTheDocument();
  });

  it('opens at the page of a quote, marks it where it stands, and scrolls to it', async () => {
    const content = [textAt(64, 80, 'Policy number:'), textAt(300, 80, 'HX-20481.')].join('\n');
    const long = new Blob([drawnPdf([{ content: '' }, { content, rotate: 180 }, { content }])]);
    const pdf = new Blob([long], { type: 'application/pdf' });
    const highlight = { page: 3, quote: 'Policy  number: HX-20481' };
    const root = show(<Preview blob={pdf} page={1} highlight={highlight} />);
    const marks = () => [...root.querySelectorAll('mark')];
    await expect
      .poll(() => marks().map((m) => m.textContent))
      .toEqual(['Policy number', 'HX-20481']);
    await expect.element(page.getByRole('combobox', { name: 'Page' })).toHaveValue('3');
    const at = marks()[0]?.getBoundingClientRect();
    const sheet = root.querySelector('canvas')?.getBoundingClientRect();
    if (!at || !sheet) throw new Error('nothing drawn');
    expect((at.bottom - sheet.top) / sheet.height).toBeCloseTo(1 - 80 / 842, 1);
    expect(at.top).toBeGreaterThan(0);
    expect(at.bottom).toBeLessThan(innerHeight);
    await expectAccessible();

    await userEvent.click(page.getByRole('button', { name: 'Previous page' }));
    await expect.element(page.getByRole('combobox', { name: 'Page' })).toHaveValue('2');
    await expect.poll(marks).toEqual([]);

    mount(shown(<Preview blob={pdf} highlight={{ page: 3, quote: 'not in it' }} />), root);
    await expect.element(page.getByRole('combobox', { name: 'Page' })).toHaveValue('3');
    await expect.element(page.getByText('Policy number:')).toBeInTheDocument();
    expect(marks()).toEqual([]);
  });

  it('does not scroll back to the quote when only its size changes', async () => {
    const lines = ['Policy number HX-20481'];
    const pdf = new Blob([samplePdf([{ title: 'Policy', lines }])], { type: 'application/pdf' });
    const highlight = { page: 1, quote: 'HX-20481' };
    const root = show(<Preview blob={pdf} highlight={highlight} />);
    await expect.poll(() => root.querySelector('mark')).not.toBeNull();
    const first = root.querySelector('mark');
    scrollTo(0, 600);
    const at = scrollY;
    expect(at).toBeGreaterThan(0);
    root.style.width = '900px';
    await expect
      .poll(() => root.querySelector('mark') !== first && !!root.querySelector('mark'))
      .toBe(true);
    expect(scrollY).toBeGreaterThan(at / 2);
    root.style.width = '';
  });

  it('that is damaged says so and offers the file', async () => {
    show(<Preview blob={new Blob(['nonsense'], { type: 'application/pdf' })} />);
    await expect.element(page.getByText(/This file is damaged/)).toBeVisible();
    await expect.element(page.getByRole('button', { name: 'Download' })).toBeVisible();
  });
});

it('shows a picture, and says when it is none', async () => {
  const root = show(<Preview blob={await picture('green')} />);
  await expect.element(page.getByRole('img', { name: 'Picture of Document' })).toBeVisible();
  mount(shown(<Preview blob={new Blob(['x'], { type: 'image/png' })} />), root);
  await expect.element(page.getByText(/This file is damaged/)).toBeVisible();
});

it('shows plain text as text, up to a limit', async () => {
  const root = show(<Preview blob={new Blob(['<b>Gate</b> code'], { type: 'text/plain' })} />);
  await expect.element(page.getByText('<b>Gate</b> code')).toBeVisible();
  await expectAccessible();
  const long = new Blob(['word '.repeat(150_000)], { type: 'text/csv' });
  mount(shown(<Preview blob={long} />), root);
  await expect.element(page.getByText(/Only the beginning/)).toBeVisible();
});

it('never draws a kind of file that can hold scripts', async () => {
  const root = show(<Preview blob={new Blob(['<svg/>'], { type: 'image/svg+xml' })} />);
  await expect.element(page.getByText(/no preview for this kind/)).toBeVisible();
  expect(root.querySelector('img')).toBeNull();
  await expectAccessible();
});

describe('a file of the household', () => {
  function setup(content: () => Promise<Blob>, item = {}) {
    const made = filesVault({
      files: [{ id: 'f1', name: 'Policy', item: { originalFilename: 'scan.pdf', ...item } }],
      content,
    });
    const file = made.v.model.files.value.get('f1');
    if (!file) throw new Error('no file');
    const node = (
      <AppContext.Provider value={made.app}>
        <Preview file={file} />
      </AppContext.Provider>
    );
    return { ...made, file, node };
  }

  it('comes from Drive, and can be asked for again after a failure', async () => {
    const answers = [
      () => Promise.reject(new GoogleError('offline', 0, 'network')),
      () => Promise.reject(new GoogleError('server', 500, 'backendError')),
      async () => PDF,
    ];
    mount(setup(() => answers.shift()?.() ?? Promise.reject(new Error('asked too often'))).node);
    await expect.element(page.getByText(/You are offline/)).toBeVisible();
    await userEvent.click(page.getByRole('button', { name: 'Try again' }));
    await expect.element(page.getByText('The document could not be loaded.')).toBeVisible();
    await userEvent.click(page.getByRole('button', { name: 'Try again' }));
    await expect.element(page.getByText('Policy number HX-20481')).toBeInTheDocument();
  });

  it('is not fetched when it is too large to show', async () => {
    const content = vi.fn(async () => PDF);
    mount(setup(content, { size: String(MAX_PREVIEW_BYTES + 1) }).node);
    await expect.element(page.getByText(/too large to show/)).toBeVisible();
    expect(content).not.toHaveBeenCalled();
  });

  it('is saved under its shown name with the original ending, or left to Drive when huge', async () => {
    const saved: string[] = [];
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (
      this: HTMLAnchorElement,
    ) {
      saved.push(this.download);
    });
    const { v, file } = setup(async () => PDF);
    await downloadFile(v, file);
    expect(saved).toEqual(['Policy.pdf']);
    const named = { ...file, item: { ...file.item, name: 'Policy.PDF' } };
    expect(downloadName(named)).toBe('Policy.PDF');

    const open = vi.spyOn(window, 'open').mockReturnValue(null);
    const huge = {
      ...file,
      item: { ...file.item, size: '6000000000', webViewLink: 'https://x.y' },
    };
    await downloadFile(v, huge);
    expect(open).toHaveBeenCalledWith('https://x.y', '_blank', 'noopener');
    expect(saved).toHaveLength(1);
    open.mockRestore();
    click.mockRestore();
  });
});

describe('printBlob', () => {
  it('prints every page of a PDF, and nothing else of the screen', async () => {
    const seen: string[] = [];
    const print = vi.spyOn(window, 'print').mockImplementation(() => {
      const box = document.body.lastElementChild;
      seen.push([...(box?.children ?? [])].map(({ tagName }) => tagName).join());
      seen.push(
        String([...(box?.children ?? [])].every((e) => (e as HTMLImageElement).naturalWidth)),
      );
    });
    expect(await printBlob('pdf', PDF)).toBe(true);
    expect(await printBlob('text', new Blob(['Gate code']))).toBe(true);
    dispatchEvent(new Event('afterprint'));
    expect(await printBlob('image', await picture('red'))).toBe(true);
    dispatchEvent(new Event('afterprint'));
    expect(seen).toEqual(['IMG,IMG,IMG', 'true', 'PRE', 'false', 'IMG', 'true']);
    expect(document.body.querySelector('img, pre')).toBeNull();
    expect(document.documentElement.className).toBe('');
    print.mockRestore();
  });

  it('leaves a very long document to Google Drive', async () => {
    const print = vi.spyOn(window, 'print').mockImplementation(() => {});
    const pages = Array.from({ length: MAX_PRINT_PAGES + 1 }, () => ({ title: 'Page', lines: [] }));
    expect(await printBlob('pdf', new Blob([samplePdf(pages)]))).toBe(false);
    expect(print).not.toHaveBeenCalled();
    print.mockRestore();
  });
});
