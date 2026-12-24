import styles from './print.module.css';

/** More would take a phone or an old laptop too long to draw. */
export const MAX_PRINT_PAGES = 100;

/** A4 at about 150 dots per inch. */
const PAGE_WIDTH = 1240;

async function pagesOf(file: Blob): Promise<Blob[] | null> {
  const { loadPdf, paintPage } = await import('./pdf.ts');
  const pdf = await loadPdf(file);
  try {
    if (pdf.numPages > MAX_PRINT_PAGES) return null;
    const { signal } = new AbortController();
    const pages: Blob[] = [];
    for (let n = 1; n <= pdf.numPages; n++) {
      const o = { width: PAGE_WIDTH, density: 1, signal, intent: 'print' } as const;
      const { canvas } = await paintPage(pdf, n, o);
      const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve));
      if (blob) pages.push(blob);
    }
    return pages;
  } finally {
    void pdf.loadingTask.destroy();
  }
}

async function imageOf(blob: Blob): Promise<HTMLImageElement> {
  const image = new Image();
  image.src = URL.createObjectURL(blob);
  await image.decode();
  return image;
}

async function sheetsOf(kind: 'pdf' | 'image' | 'text', file: Blob): Promise<Element[] | null> {
  if (kind === 'text') {
    const text = document.createElement('pre');
    text.textContent = await file.text();
    return [text];
  }
  const pictures = kind === 'pdf' ? await pagesOf(file) : [file];
  return pictures && Promise.all(pictures.map(imageOf));
}

/**
 * Opens the print dialog with the document alone. The content security policy keeps a PDF out of a
 * frame, so its pages are printed as pictures. False when it has too many pages for that.
 */
export async function printBlob(kind: 'pdf' | 'image' | 'text', file: Blob): Promise<boolean> {
  const sheets = await sheetsOf(kind, file);
  if (!sheets) return false;
  const box = document.createElement('div');
  box.className = styles.sheets ?? '';
  box.append(...sheets);
  document.body.append(box);
  document.documentElement.classList.add(styles.printing ?? '');
  // Some browsers return from print() before the dialog is closed.
  addEventListener(
    'afterprint',
    () => {
      box.remove();
      document.documentElement.classList.remove(styles.printing ?? '');
      for (const sheet of sheets) if (sheet instanceof Image) URL.revokeObjectURL(sheet.src);
    },
    { once: true },
  );
  print();
  return true;
}
