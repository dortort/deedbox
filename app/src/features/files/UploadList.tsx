import type { VNode } from 'preact';
import { formatBytes } from '../../i18n/format.ts';
import { driveFull } from '../../shell/attempt.ts';
import { Link } from '../../shell/router.ts';
import { cancel, retry } from '../../uploads/queue.ts';
import type { UploadItem } from '../../uploads/queue.ts';
import { Icon } from '../../ui/Icon.tsx';
import { IconButton } from '../../ui/IconButton.tsx';
import { t } from './strings.ts';
import styles from './add.module.css';

function said({ status, sent, size, problem }: UploadItem): string {
  switch (status) {
    case 'waiting':
      return t('uploadWaiting');
    case 'paused':
      return t('paused');
    case 'done':
      return t('uploadDone');
    case 'uploading':
      return t('uploadSent', { sent: formatBytes(sent), size: formatBytes(size) });
    case 'failed':
      if (problem === 'offline') return t('failedOffline');
      if (problem === 'quota') return driveFull();
      return problem === 'no-access' ? t('failedNoAccess') : t('failedOther');
  }
}

export function UploadList(p: { items: readonly UploadItem[] }): VNode {
  return (
    <ul class={styles.uploads}>
      {p.items.map((item) => {
        const { key, name, status, sent, size, fileId } = item;
        const isFailed = status === 'failed';
        return (
          <li key={key} class={styles[status]}>
            <Icon name={isFailed ? 'warning' : status === 'done' ? 'check' : 'file'} />
            <div class={styles.upload}>
              {fileId === null ? <span>{name}</span> : <Link href={`/f/${fileId}`}>{name}</Link>}
              <span class={styles.muted}>{said(item)}</span>
              {(status === 'uploading' || status === 'paused') && (
                <progress aria-label={name} value={sent} max={size || 1} />
              )}
            </div>
            {isFailed && (
              <IconButton
                icon="refresh"
                label={t('retryUpload', { name })}
                onClick={() => retry(key)}
              />
            )}
            {status !== 'done' && (
              <IconButton
                icon="close"
                label={isFailed ? t('gaveUp', { name }) : t('cancelUpload', { name })}
                onClick={() => cancel(key)}
              />
            )}
          </li>
        );
      })}
    </ul>
  );
}
