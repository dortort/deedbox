import type { VNode } from 'preact';
import type { SlotProps } from '../../feature.ts';
import { Link } from '../../shell/router.ts';
import { buttonClass } from '../../ui/Button.tsx';
import { Icon } from '../../ui/Icon.tsx';
import { t } from './strings.ts';
import { letterPath, lettersOf, mayWrite } from './which.ts';
import styles from './letters.module.css';

export default function LetterPanel({ vault, page }: SlotProps['page.section']): VNode {
  const isWritten = lettersOf(vault, page.id).length > 0;
  const canWrite = mayWrite(vault, page);
  return (
    <div class={styles.panel}>
      {canWrite && <p class={styles.muted}>{t('panelHelp')}</p>}
      <Link href={letterPath(page.id)} class={buttonClass()}>
        <Icon name={canWrite ? 'edit' : 'show'} />
        {canWrite ? t(isWritten ? 'open' : 'start') : t('read')}
      </Link>
    </div>
  );
}
