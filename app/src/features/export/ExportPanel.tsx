import type { VNode } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import { online } from '../../core/online.ts';
import type { ExportProgress } from '../../export/export.ts';
import { kindOfPlace, SAFE_IN_MEMORY } from '../../export/place.ts';
import type { PlaceKind } from '../../export/place.ts';
import { sizeOfExport } from '../../export/plan.ts';
import { t } from '../../export/strings.ts';
import type { SlotProps } from '../../feature.ts';
import { formatBytes, formatNumber } from '../../i18n/format.ts';
import { attempt } from '../../shell/attempt.ts';
import { navigate, route } from '../../shell/router.ts';
import { Banner } from '../../ui/Banner.tsx';
import { Button } from '../../ui/Button.tsx';
import { Checkbox } from '../../ui/Checkbox.tsx';
import { Progress } from '../../ui/Progress.tsx';
import { fieldLock, requestUnlock } from '../../vault/fieldLock.ts';
import type { OpenVault } from '../../vault/open.ts';
import { startExport } from './run.ts';
import { cancelExport, lastExport } from './state.ts';
import type { Shown } from './state.ts';
import styles from './ExportPanel.module.css';

/** The ZIP has a list of all of them. */
const MOST_LISTED = 10;

type Size = Extract<Shown, { state: 'running' }>['total'];

export default function ExportPanel(p: SlotProps['settings.section']): VNode | null {
  return p.vault && <Panel vault={p.vault} />;
}

function Panel({ vault }: { vault: OpenVault }): VNode {
  const [sensitive, setSensitive] = useState(true);
  const ref = useRef<HTMLDivElement>(null);
  const last = lastExport.value;
  const isRunning = last?.state === 'running';
  const size = sizeOfExport(vault, sensitive);
  const place = usePlace(size.bytes);

  const focusStart = () => ref.current?.querySelector<HTMLElement>('[data-start]')?.focus();
  const outcomeRef = useRef<HTMLDivElement>(null);
  const state = last?.state;
  const seenRef = useRef(state);
  useEffect(() => {
    if (seenRef.current === state) return;
    seenRef.current = state;
    const { bottom = 0, top = 0 } = ref.current?.getBoundingClientRect() ?? {};
    // Whoever has gone on to another section is left alone there.
    if (bottom > 0 && top < innerHeight) outcomeRef.current?.scrollIntoView({ block: 'nearest' });
  }, [state]);

  const isAsked = route.value.query.get('export') === 'show';
  useEffect(() => {
    if (!isAsked) return;
    navigate('/settings', { replace: true });
    ref.current?.scrollIntoView({ block: 'center' });
    focusStart();
  }, [isAsked]);

  return (
    <div class={styles.panel} ref={ref}>
      <p>{t(vault.role === 'partial' ? 'introPartial' : 'intro')}</p>
      <Checkbox
        label={t('sensitive')}
        help={t('sensitiveHelp')}
        checked={sensitive}
        disabled={isRunning}
        onChange={setSensitive}
      />
      {sensitive && vault.model.locked.value && fieldLock.value === null && <Locked />}
      {place === 'memory' && size.bytes > SAFE_IN_MEMORY && (
        <Banner tone="warn">{t('inMemory', { size: formatBytes(size.bytes) })}</Banner>
      )}
      <div class={styles.start}>
        <Button
          variant="primary"
          icon="download"
          data-start
          busy={isRunning}
          onClick={() => void startExport(vault, sensitive)}
        >
          {t('start')}
        </Button>
        {!isRunning && (
          <span class={styles.muted}>
            {t('size', { n: size.files, size: formatBytes(size.bytes) })}
          </span>
        )}
      </div>
      {last && (
        <div ref={outcomeRef}>
          {last.state === 'running' && (
            <Running
              progress={last.progress}
              total={last.total}
              onCancel={() => {
                cancelExport();
                // The button to cancel goes away and would take the focus with it.
                focusStart();
              }}
            />
          )}
          {last.state === 'failed' && <Banner tone="danger">{last.message}</Banner>}
          {last.state === 'done' && <Done {...last} />}
        </div>
      )}
    </div>
  );
}

function usePlace(bytes: number): PlaceKind | null {
  const [place, setPlace] = useState<PlaceKind | null>(null);
  useEffect(() => {
    let isStale = false;
    void (async () => {
      const kind = await kindOfPlace(bytes);
      if (!isStale) setPlace(kind);
    })();
    return () => {
      isStale = true;
    };
  }, [bytes]);
  return place;
}

function Locked(): VNode {
  const unlock = requestUnlock.value;
  return (
    <Banner
      action={
        unlock && <Button onClick={() => void attempt(async () => unlock())}>{t('unlock')}</Button>
      }
    >
      {t('locked')}
    </Banner>
  );
}

function stepOf(progress: ExportProgress | null, total: Size): { label: string; value?: number } {
  if (!online.value) return { label: t('waiting') };
  switch (progress?.step) {
    case 'summary':
      return {
        label: t('summary'),
        ...(progress.fraction !== null && { value: progress.fraction }),
      };
    case 'files':
      return {
        label: t('files', {
          done: formatNumber(progress.files),
          n: total.files,
          got: formatBytes(progress.bytes),
          size: formatBytes(total.bytes),
        }),
        // Without a byte to wait for there is nothing to measure.
        ...(total.bytes > 0 && { value: Math.min(1, progress.bytes / total.bytes) }),
      };
    case 'finishing':
      return { label: t('finishing') };
    case undefined:
      return { label: t('preparing') };
  }
}

function Running(p: { progress: ExportProgress | null; total: Size; onCancel: () => void }): VNode {
  return (
    <div class={styles.running}>
      <Progress {...stepOf(p.progress, p.total)} />
      <p class={styles.muted}>{t('stay')}</p>
      <Button onClick={p.onCancel}>{t('cancel')}</Button>
    </div>
  );
}

function Done({ missing, name, place }: Extract<Shown, { state: 'done' }>): VNode {
  if (missing.length === 0) {
    return <Banner tone="ok">{t(place === 'picked' ? 'donePicked' : 'done', { name })}</Banner>;
  }
  const others = missing.length - MOST_LISTED;
  return (
    <Banner tone="warn">
      <p>{t('doneSome', { n: missing.length, name })}</p>
      <ul class={styles.missing} aria-label={t('missing')}>
        {missing.slice(0, MOST_LISTED).map(({ link, path, reason }) => (
          <li key={path}>
            {link ? (
              <a href={link} target="_blank" rel="noreferrer">
                {path}
              </a>
            ) : (
              path
            )}
            <span class={styles.reason}>{t(reason)}</span>
          </li>
        ))}
        {others > 0 && <li>{t('more', { n: others })}</li>}
      </ul>
    </Banner>
  );
}
