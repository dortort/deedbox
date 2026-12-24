import type { VNode } from 'preact';
import { formatNumber } from '../../i18n/format.ts';
import { levelOf } from '../../score/compute.ts';
import type { Level } from '../../score/compute.ts';
import { t } from './strings.ts';
import styles from './readiness.module.css';

export function levelTexts(score: number): { name: string; help: string } {
  const texts: Record<Level, { name: string; help: string }> = {
    start: { name: t('levelStart'), help: t('levelStartHelp') },
    progress: { name: t('levelProgress'), help: t('levelProgressHelp') },
    good: { name: t('levelGood'), help: t('levelGoodHelp') },
    ready: { name: t('levelReady'), help: t('levelReadyHelp') },
  };
  return texts[levelOf(score)];
}

export function Gauge(p: { score: number; small?: true }): VNode {
  const { score, small } = p;
  return (
    <div class={`${styles.gauge} ${small ? styles.small : ''}`}>
      <svg viewBox="0 0 120 120" aria-hidden="true">
        <circle class={styles.track} cx="60" cy="60" r="52" />
        {score > 0 && (
          <circle
            class={styles.arc}
            cx="60"
            cy="60"
            r="52"
            pathLength={100}
            stroke-dasharray={`${score} 100`}
            transform="rotate(-90 60 60)"
          />
        )}
      </svg>
      <p class={styles.figure}>
        <span class={styles.number}>{formatNumber(score)}</span> <span>{t('outOf')}</span>
      </p>
    </div>
  );
}

/** The text beside it says the same number. */
export function Bar(p: { score: number }): VNode {
  return (
    <svg class={styles.bar} viewBox="0 0 100 6" preserveAspectRatio="none" aria-hidden="true">
      <rect class={styles.barFill} width={p.score} height="6" />
    </svg>
  );
}
