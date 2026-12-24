import type { PDFDocumentProxy } from 'pdfjs-dist';
import type { VNode } from 'preact';
import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';
import { formatNumber } from '../i18n/format.ts';
import { IconButton } from '../ui/IconButton.tsx';
import { Select } from '../ui/Select.tsx';
import { Spinner } from '../ui/Spinner.tsx';
import type { DocumentProblem } from './problem.ts';
import { t } from './strings.ts';
import styles from './Preview.module.css';

/** Much of the app never needs it, and it is large. */
const library = () => import('./pdf.ts');

export function PdfView(p: {
  blob: Blob;
  page: number;
  highlight?: { page: number; quote: string } | undefined;
  onProblem: (problem: DocumentProblem) => void;
}): VNode {
  const { blob, highlight, onProblem } = p;
  const [pdf, setPdf] = useState<PDFDocumentProxy | null>(null);
  const wanted = highlight?.page ?? p.page;
  const [page, setPage] = useState(wanted);

  useEffect(() => setPage(wanted), [wanted, highlight?.quote]);
  useEffect(() => {
    let current = true;
    let opened: PDFDocumentProxy | null = null;
    const open = async () => {
      setPdf(null);
      try {
        const { loadPdf } = await library();
        opened = await loadPdf(blob);
        if (current) setPdf(opened);
        else void opened.loadingTask.destroy();
      } catch (error) {
        console.warn(error);
        const { problem } = error as { problem?: DocumentProblem };
        if (current) onProblem(problem ?? 'unavailable');
      }
    };
    void open();
    return () => {
      current = false;
      void opened?.loadingTask.destroy();
    };
  }, [blob, onProblem]);

  if (!pdf) {
    return (
      <div class={styles.none}>
        <Spinner label={t('loading')} />
      </div>
    );
  }
  const total = pdf.numPages;
  const at = Math.min(Math.max(1, Math.trunc(page)), total);
  return (
    <div class={styles.pdf}>
      {total > 1 && (
        <div class={styles.pager}>
          <IconButton
            icon="up"
            label={t('previous')}
            aria-disabled={at === 1}
            onClick={() => setPage(Math.max(1, at - 1))}
          />
          <Select
            label={t('page')}
            hideLabel
            required
            value={String(at)}
            options={Array.from({ length: total }, (_, i) => ({
              value: String(i + 1),
              label: formatNumber(i + 1),
            }))}
            onChange={(value) => setPage(Number(value))}
          />
          <span>{t('ofPages', { n: total })}</span>
          <IconButton
            icon="down"
            label={t('next')}
            aria-disabled={at === total}
            onClick={() => setPage(Math.min(total, at + 1))}
          />
          <span class="visually-hidden" role="status">
            {t('pageOf', { page: at, n: total })}
          </span>
        </div>
      )}
      <Sheet
        pdf={pdf}
        page={at}
        quote={highlight?.page === at ? highlight.quote : undefined}
        onProblem={onProblem}
      />
    </div>
  );
}

function Sheet(p: {
  pdf: PDFDocumentProxy;
  page: number;
  quote: string | undefined;
  onProblem: (problem: DocumentProblem) => void;
}): VNode {
  const { pdf, page, quote, onProblem } = p;
  const boxRef = useRef<HTMLDivElement>(null);
  const shownRef = useRef('');
  const [width, setWidth] = useState(0);

  useLayoutEffect(() => {
    const box = boxRef.current;
    if (!box) return;
    const measure = () => setWidth(Math.floor(box.clientWidth));
    measure();
    const resized = new ResizeObserver(measure);
    resized.observe(box);
    return () => resized.disconnect();
  }, []);

  useEffect(() => {
    if (width === 0) return;
    const abort = new AbortController();
    const show = async () => {
      const { layText, paintPage } = await library();
      const { canvas } = await paintPage(pdf, page, {
        width,
        density: devicePixelRatio,
        signal: abort.signal,
      });
      canvas.setAttribute('aria-hidden', 'true');
      const words = document.createElement('div');
      words.className = styles.words ?? '';
      // The page before stays until this one is ready, so that nothing flickers.
      boxRef.current?.replaceChildren(canvas, words);
      await layText(pdf, page, words, { width, quote });
      if (abort.signal.aborted) return;
      // Drawing the page again in another size must not move what the person has scrolled to.
      const shown = `${page} ${quote ?? ''}`;
      if (shown !== shownRef.current)
        words.querySelector('mark')?.scrollIntoView({ block: 'nearest' });
      shownRef.current = shown;
    };
    show().catch((error: unknown) => {
      if (abort.signal.aborted) return;
      console.warn(error);
      onProblem('broken');
    });
    return () => abort.abort();
  }, [pdf, page, quote, width, onProblem]);

  return <div ref={boxRef} class={styles.sheet} />;
}
