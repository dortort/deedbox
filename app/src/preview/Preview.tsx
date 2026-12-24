import type { VNode } from 'preact';
import { useEffect, useState } from 'preact/hooks';
import { useApp } from '../app.ts';
import { GoogleError } from '../google/http.ts';
import { Button } from '../ui/Button.tsx';
import { EmptyState } from '../ui/EmptyState.tsx';
import { Spinner } from '../ui/Spinner.tsx';
import { openContent } from '../vault/content.ts';
import type { VaultFile } from '../vault/model.ts';
import { downloadFile, saveBlob, sizeOf } from './download.ts';
import { MAX_PREVIEW_BYTES, previewKind } from './kind.ts';
import type { PreviewKind } from './kind.ts';
import { PdfView } from './PdfView.tsx';
import type { DocumentProblem } from './problem.ts';
import { t } from './strings.ts';
import styles from './Preview.module.css';

const MAX_TEXT_BYTES = 500_000;

export interface PreviewProps {
  /** One of these: a file of the open household, or something that is not in Drive yet. */
  file?: VaultFile;
  blob?: Blob;
  /** Of a PDF, from 1. */
  page?: number;
  /** Opens a PDF at this page and marks the quote in it, unless the page is only a picture. */
  highlight?: { page: number; quote: string };
}

type Content =
  | { state: 'loading' }
  /** `version` tells a new content from the one before. */
  | { state: 'ready'; blob: Blob; version: number }
  | { state: 'failed'; offline: boolean };

let versions = 0;

function useContent(file: VaultFile | undefined, blob: Blob | undefined, wanted: boolean) {
  const vault = useApp().vault.value;
  const [content, setContent] = useState<Content>({ state: 'loading' });
  const [attempt, setAttempt] = useState(0);
  const id = file?.id;
  const checksum = file?.item.md5Checksum;
  useEffect(() => {
    if (!wanted) return;
    const abort = new AbortController();
    const show = async () => {
      setContent({ state: 'loading' });
      try {
        const found = blob ?? (vault && id && (await openContent(vault, id, abort.signal)));
        if (abort.signal.aborted || !found) return;
        versions += 1;
        setContent({ state: 'ready', blob: found, version: versions });
      } catch (error) {
        if (abort.signal.aborted) return;
        console.warn(error);
        const offline = error instanceof GoogleError && error.kind === 'offline';
        setContent({ state: 'failed', offline });
      }
    };
    void show();
    return () => abort.abort();
  }, [vault, id, checksum, blob, wanted, attempt]);
  return { content, retry: () => setAttempt(attempt + 1) };
}

export function Preview(p: PreviewProps): VNode {
  const { file, blob } = p;
  const kind = previewKind(file?.item.mimeType ?? blob?.type ?? '');
  const isTooLarge = (file ? sizeOf(file) : (blob?.size ?? 0)) > MAX_PREVIEW_BYTES;
  const { content, retry } = useContent(file, blob, kind !== null && !isTooLarge);

  if (kind === null) return <Instead {...p} text={t('noPreview')} />;
  if (isTooLarge) return <Instead {...p} text={t('tooLarge')} />;
  switch (content.state) {
    case 'loading':
      return (
        <div class={styles.none}>
          <Spinner label={t('loading')} />
        </div>
      );
    case 'failed':
      return <Failed text={content.offline ? t('notHere') : t('unavailable')} onRetry={retry} />;
    case 'ready':
      return (
        <Shown key={content.version} {...p} kind={kind} content={content.blob} onRetry={retry} />
      );
  }
}

/** Says why nothing is shown, and offers the file itself. */
function Instead(p: PreviewProps & { text: string }): VNode {
  const { file, blob } = p;
  const vault = useApp().vault.value;
  const save = async () => {
    if (blob) saveBlob(blob, t('document'));
    else if (file && vault) await downloadFile(vault, file).catch(console.warn);
  };
  return (
    <div class={styles.none}>
      <EmptyState
        icon="file"
        action={
          <Button icon="download" onClick={() => void save()}>
            {t('download')}
          </Button>
        }
      >
        <p>{p.text}</p>
      </EmptyState>
    </div>
  );
}

function Failed(p: { text: string; onRetry: () => void }): VNode {
  return (
    <div class={styles.none}>
      <EmptyState
        icon="warning"
        action={
          <Button icon="refresh" onClick={p.onRetry}>
            {t('tryAgain')}
          </Button>
        }
      >
        <p>{p.text}</p>
      </EmptyState>
    </div>
  );
}

function Shown(p: PreviewProps & { kind: PreviewKind; content: Blob; onRetry: () => void }): VNode {
  const { kind, content, file } = p;
  const [problem, setProblem] = useState<DocumentProblem | null>(null);
  if (problem === 'unavailable') return <Failed text={t('unavailable')} onRetry={p.onRetry} />;
  if (problem !== null) return <Instead {...p} text={t(problem)} />;
  switch (kind) {
    case 'pdf':
      return (
        <PdfView blob={content} page={p.page ?? 1} highlight={p.highlight} onProblem={setProblem} />
      );
    case 'image':
      return (
        <ImageView
          blob={content}
          name={file?.item.name ?? t('document')}
          onBroken={() => setProblem('broken')}
        />
      );
    case 'text':
      return <TextView blob={content} />;
  }
}

function ImageView(p: { blob: Blob; name: string; onBroken: () => void }): VNode {
  const [url, setUrl] = useState<string>();
  useEffect(() => {
    const made = URL.createObjectURL(p.blob);
    setUrl(made);
    return () => URL.revokeObjectURL(made);
  }, [p.blob]);
  return (
    <figure class={styles.picture}>
      {url && <img src={url} alt={t('image', { name: p.name })} onError={p.onBroken} />}
    </figure>
  );
}

function TextView(p: { blob: Blob }): VNode {
  const [text, setText] = useState('');
  useEffect(() => {
    let current = true;
    const read = async () => {
      const found = await p.blob.slice(0, MAX_TEXT_BYTES).text();
      if (current) setText(found);
    };
    void read();
    return () => {
      current = false;
    };
  }, [p.blob]);
  return (
    <div>
      <pre class={styles.text}>{text}</pre>
      {p.blob.size > MAX_TEXT_BYTES && <p class={styles.note}>{t('textCut')}</p>}
    </div>
  );
}
