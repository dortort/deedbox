import type { VNode } from 'preact';
import type { SlotProps } from '../../feature.ts';
import { Button } from '../../ui/Button.tsx';
import { Card } from '../../ui/Card.tsx';
import { closeHint, install } from './install.ts';
import { t } from './strings.ts';
import styles from './InstallHint.module.css';

export default function InstallHint(p: SlotProps['home.card']): VNode {
  return (
    <Card title={t('hintTitle')}>
      <p>{t('hintWhy')}</p>
      <div class={styles.buttons}>
        <Button variant="primary" onClick={() => void install()}>
          {t('showMe')}
        </Button>
        <Button variant="quiet" onClick={() => void closeHint(p.vault)}>
          {t('notNow')}
        </Button>
      </div>
    </Card>
  );
}
