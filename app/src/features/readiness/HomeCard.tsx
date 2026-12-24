import type { VNode } from 'preact';
import type { SlotProps } from '../../feature.ts';
import { registryLabel } from '../../i18n/messages.ts';
import { isHidden, scoreOf } from '../../score/household.ts';
import { Link } from '../../shell/router.ts';
import { buttonClass } from '../../ui/Button.tsx';
import { Gauge, levelTexts } from './Gauge.tsx';
import { t } from './strings.ts';
import styles from './readiness.module.css';

export default function HomeCard({ vault }: SlotProps['home.card']): VNode {
  const { score, suggestions } = scoreOf(vault);
  const next = suggestions.find(({ item }) => !isHidden(vault, item.id));
  return (
    <div class={styles.home}>
      <Gauge score={score} small />
      <div class={styles.homeText}>
        <p class={styles.level}>{levelTexts(score).name}</p>
        {score === 100 ? (
          <p class={styles.muted}>{t('allDone')}</p>
        ) : (
          next && (
            <p class={styles.muted}>{t('nextUp', { what: registryLabel(next.item.label) })}</p>
          )
        )}
        <Link href="/readiness" class={buttonClass()}>
          {t('see')}
        </Link>
      </div>
    </div>
  );
}
