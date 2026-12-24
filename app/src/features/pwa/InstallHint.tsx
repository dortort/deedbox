import type { VNode } from 'preact';
import type { SlotProps } from '../../feature.ts';
import { Button } from '../../ui/Button.tsx';
import { closeHint, install } from './install.ts';
import { t } from './strings.ts';
import styles from './panels.module.css';

export default function InstallHint(p: SlotProps['home.card']): VNode {
  return (
    <div class={styles.panel}>
      <p>{t('hintWhy')}</p>
      <div class={styles.buttons}>
        <Button variant="primary" onClick={() => void install()}>
          {t('showMe')}
        </Button>
        <Button variant="quiet" onClick={() => void closeHint(p.vault)}>
          {t('notNow')}
        </Button>
      </div>
    </div>
  );
}
