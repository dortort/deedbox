import type { VNode } from 'preact';
import { Button } from '../../ui/Button.tsx';
import { Dialog } from '../../ui/Dialog.tsx';
import { t } from './strings.ts';
import styles from './HowTo.module.css';

/** For iPhone and iPad, where only the person can add an app. */
export default function HowTo(p: { close: (result: null) => void }): VNode {
  const close = () => p.close(null);
  return (
    <Dialog
      title={t('install')}
      size="small"
      onClose={close}
      actions={<Button onClick={close}>{t('close')}</Button>}
    >
      <ol class={styles.steps}>
        <li>{t('stepShare')}</li>
        <li>{t('stepAdd')}</li>
        <li>{t('stepOpen')}</li>
      </ol>
    </Dialog>
  );
}
