import type { VNode } from 'preact';
import { useRef, useState } from 'preact/hooks';
import { useApp } from '../../app.ts';
import { formatInstant } from '../../i18n/format.ts';
import { attempt } from '../../shell/attempt.ts';
import { Link } from '../../shell/router.ts';
import { toast } from '../../shell/toasts.tsx';
import { savedSummary } from '../../summary/state.ts';
import { Badge } from '../../ui/Badge.tsx';
import { Banner } from '../../ui/Banner.tsx';
import { Button } from '../../ui/Button.tsx';
import { Card } from '../../ui/Card.tsx';
import { Checkbox } from '../../ui/Checkbox.tsx';
import { Progress } from '../../ui/Progress.tsx';
import { fieldLock, requestUnlock } from '../../vault/fieldLock.ts';
import type { OpenVault } from '../../vault/open.ts';
import { t } from './strings.ts';
import styles from './Summary.module.css';
import { useIsCurrent, useSummary } from './working.ts';
import type { Target, Working } from './working.ts';

export default function Summary(): VNode {
  const vault = useApp().vault.value;
  return (
    <div class={styles.screen}>
      <header class={styles.header}>
        <h1>{t('title')}</h1>
        <p class={styles.muted}>{t('intro')}</p>
      </header>
      {vault && (
        <>
          <Saved vault={vault} />
          <Make vault={vault} />
        </>
      )}
    </div>
  );
}

function Saved({ vault }: { vault: OpenVault }): VNode {
  const file = savedSummary(vault);
  const isCurrent = useIsCurrent(vault);
  return (
    <Card title={t('saved')}>
      <div class={styles.stack}>
        {file ? (
          <>
            <p class={styles.state}>
              {t('savedOn', { date: formatInstant(file.item.modifiedTime) })}
              {isCurrent !== null && (
                <Badge tone={isCurrent ? 'ok' : 'warn'}>
                  {t(isCurrent ? 'current' : 'outdated')}
                </Badge>
              )}
            </p>
            {isCurrent === false && <p>{t('outdatedHelp')}</p>}
            <p>
              <Link href={`/f/${file.id}`}>{t('open')}</Link>
            </p>
          </>
        ) : (
          <p>{t('none')}</p>
        )}
      </div>
    </Card>
  );
}

function Make({ vault }: { vault: OpenVault }): VNode {
  const [sensitive, setSensitive] = useState(true);
  const { cancel, error, start, working } = useSummary(vault, () => toast(t('didSave')));
  const startedRef = useRef<HTMLDivElement>(null);
  const [last, setLast] = useState<Target>('save');
  const canSave = vault.editable.value;

  const run = (target: Target) => {
    setLast(target);
    void start(target, sensitive);
  };
  const stop = () => {
    cancel();
    // The button to cancel goes away and would take the focus with it.
    startedRef.current?.querySelector<HTMLElement>(`[data-target=${last}]`)?.focus();
  };

  return (
    <Card title={t('make')}>
      <div class={styles.stack}>
        <Checkbox
          label={t('sensitive')}
          help={t('sensitiveHelp')}
          checked={sensitive}
          disabled={working !== null}
          onChange={setSensitive}
        />
        {vault.model.locked.value && sensitive && <Locked />}
        {error !== null && <Banner tone="danger">{error}</Banner>}
        {!canSave && <p class={styles.muted}>{t('readOnly')}</p>}
        <div class={styles.buttons} ref={startedRef}>
          {canSave && (
            <Button
              variant="primary"
              icon="summary"
              data-target="save"
              busy={working !== null}
              onClick={() => run('save')}
            >
              {t('save')}
            </Button>
          )}
          <Button
            icon="download"
            data-target="download"
            busy={working !== null}
            onClick={() => run('download')}
          >
            {t('download')}
          </Button>
        </div>
        {working && <Running working={working} onCancel={stop} />}
      </div>
    </Card>
  );
}

function Locked(): VNode {
  const unlock = requestUnlock.value;
  const isOpen = fieldLock.value !== null;
  return (
    <Banner
      action={
        !isOpen &&
        unlock && <Button onClick={() => void attempt(async () => unlock())}>{t('unlock')}</Button>
      }
    >
      {t('lockedSave')} {t(isOpen ? 'openDownload' : 'lockedDownload')}
    </Banner>
  );
}

function Running(p: { working: Working; onCancel: () => void }): VNode {
  const { fraction, target } = p.working;
  const isUploading = target === 'save' && fraction === 1;
  const label = isUploading ? 'uploading' : fraction === null ? 'preparing' : 'writing';
  return (
    <div class={styles.stack}>
      <Progress label={t(label)} {...(fraction !== null && !isUploading && { value: fraction })} />
      <p class={styles.muted}>{t('stay')}</p>
      <div class={styles.buttons}>
        <Button onClick={p.onCancel}>{t('cancel')}</Button>
      </div>
    </div>
  );
}
