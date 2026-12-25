import type { VNode } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import { formatInstant } from '../../i18n/format.ts';
import type { Designee } from '../../legacy/designee.ts';
import { makeKit } from '../../legacy/kit.ts';
import { saveBlob } from '../../preview/download.ts';
import { explain } from '../../shell/attempt.ts';
import { toast } from '../../shell/toasts.tsx';
import { Banner } from '../../ui/Banner.tsx';
import { Button } from '../../ui/Button.tsx';
import { Card } from '../../ui/Card.tsx';
import { Checkbox } from '../../ui/Checkbox.tsx';
import { Progress } from '../../ui/Progress.tsx';
import type { OpenVault } from '../../vault/open.ts';
import { t } from './strings.ts';
import styles from './legacy.module.css';

export function KitCard({ designee, vault }: { vault: OpenVault; designee: Designee }): VNode {
  const { agreement, member } = designee;
  const { kitPrintedAt } = agreement;
  const name = member.name || member.email;
  const [sensitive, setSensitive] = useState(true);
  /** Null while nothing is under way. */
  const [fraction, setFraction] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const runningRef = useRef<AbortController | null>(null);
  const buttonsRef = useRef<HTMLDivElement>(null);
  useEffect(() => () => runningRef.current?.abort(), []);
  const isBusy = fraction !== null;

  const make = async () => {
    const stopping = new AbortController();
    const { signal } = stopping;
    runningRef.current = stopping;
    setError(null);
    setFraction(0);
    const onProgress = (done: number) => {
      if (!signal.aborted) setFraction(done);
    };
    try {
      const kit = await makeKit(vault, { sensitive, onProgress }, signal);
      saveBlob(kit, t('kitFile'));
      toast(t('didMake'));
    } catch (caught) {
      if (!signal.aborted) {
        console.warn(caught);
        setError(explain(caught, t('kitFailed')));
      }
    } finally {
      setFraction(null);
    }
  };
  const cancel = () => {
    runningRef.current?.abort();
    // The button to cancel goes away and would take the focus with it.
    buttonsRef.current?.querySelector('button')?.focus();
  };

  return (
    <Card title={t('kit')}>
      <div class={styles.stack}>
        <p>{t('kitIntro', { name })}</p>
        <p>{t('kitSummary', { name })}</p>
        <Checkbox
          label={t('sensitive')}
          help={t('sensitiveHelp')}
          checked={sensitive}
          disabled={isBusy}
          onChange={setSensitive}
        />
        {vault.model.locked.value && <Banner>{t('locked')}</Banner>}
        {error !== null && <Banner tone="danger">{error}</Banner>}
        <p class={styles.muted}>
          {kitPrintedAt ? t('madeOn', { date: formatInstant(kitPrintedAt) }) : t('notMade')}
        </p>
        <div class={styles.buttons} ref={buttonsRef}>
          <Button
            variant="primary"
            icon="download"
            busy={isBusy}
            disabled={!vault.editable.value}
            onClick={() => void make()}
          >
            {t(kitPrintedAt ? 'makeAgain' : 'make')}
          </Button>
        </div>
        {isBusy && (
          <>
            <Progress
              label={t(fraction === 1 ? 'writing' : 'preparing')}
              {...(fraction > 0 && fraction < 1 && { value: fraction })}
            />
            <p class={styles.muted}>{t('stay')}</p>
            <div class={styles.buttons}>
              <Button onClick={cancel}>{t('cancel')}</Button>
            </div>
          </>
        )}
      </div>
    </Card>
  );
}
