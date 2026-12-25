import type { VNode } from 'preact';
import type { SlotProps } from '../../feature.ts';
import { designeeOf } from '../../legacy/designee.ts';
import { Link } from '../../shell/router.ts';
import { buttonClass } from '../../ui/Button.tsx';
import { t } from './strings.ts';
import styles from './legacy.module.css';

export default function HomeCard({ vault }: SlotProps['home.card']): VNode | null {
  const member = designeeOf(vault)?.member;
  if (!member) return null;
  return (
    <div class={styles.stack}>
      <p>{t('reviewCard', { name: member.name || member.email })}</p>
      <div class={styles.buttons}>
        <Link href="/legacy" class={buttonClass()}>
          {t('reviewOpen')}
        </Link>
      </div>
    </div>
  );
}
