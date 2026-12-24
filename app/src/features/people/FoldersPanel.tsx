import type { VNode } from 'preact';
import { useState } from 'preact/hooks';
import type { SlotProps } from '../../feature.ts';
import { registryLabel } from '../../i18n/messages.ts';
import { attempt } from '../../shell/attempt.ts';
import { Button } from '../../ui/Button.tsx';
import { Icon } from '../../ui/Icon.tsx';
import { canDismiss } from '../../vault/ops/dismiss.ts';
import { addFolders, declineFolders, missingFolders } from './folders.ts';
import { t } from './strings.ts';
import styles from './FoldersPanel.module.css';

export default function FoldersPanel({ vault: v, page }: SlotProps['page.section']): VNode {
  const [busy, setBusy] = useState(false);
  const add = async () => {
    setBusy(true);
    await attempt(() => addFolders(v, page.id), t('foldersFailed'));
    setBusy(false);
  };
  return (
    <div class={styles.panel}>
      <p>{t('foldersText', { name: page.title })}</p>
      <ul class={styles.names}>
        {missingFolders(v, page).map((name) => (
          <li key={name}>
            <Icon name="folder" />
            {registryLabel(name)}
          </li>
        ))}
      </ul>
      <div class={styles.buttons}>
        <Button icon="add" busy={busy} onClick={() => void add()}>
          {t('addFolders')}
        </Button>
        {canDismiss(v) && !busy && (
          <Button
            variant="quiet"
            onClick={() => void attempt(() => declineFolders(v, page.id), t('dismissFailed'))}
          >
            {t('notNow')}
          </Button>
        )}
      </div>
    </div>
  );
}
