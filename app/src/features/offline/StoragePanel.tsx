import type { VNode } from 'preact';
import { useEffect, useState } from 'preact/hooks';
import { useApp } from '../../app.ts';
import { formatBytes } from '../../i18n/format.ts';
import { onDevice, readCopies } from '../../offline/copies.ts';
import { t } from '../../offline/strings.ts';
import { Button } from '../../ui/Button.tsx';
import { Card } from '../../ui/Card.tsx';
import styles from './StoragePanel.module.css';

interface Use {
  count: number;
  size: number;
  /** All the browser counts for this site. */
  total: number | undefined;
  persisted: boolean;
}

/** What Deedbox keeps on this device, of all households. */
export default function StoragePanel(): VNode {
  const { cache } = useApp();
  const present = onDevice.value;
  const [use, setUse] = useState<Use | null>(null);
  const [refused, setRefused] = useState(false);

  useEffect(() => {
    let current = true;
    const look = async () => {
      const [copies, { usage }, persisted] = await Promise.all([
        readCopies(cache),
        navigator.storage.estimate(),
        navigator.storage.persisted(),
      ]);
      const size = copies.reduce((sum, copy) => sum + copy.size, 0);
      if (current) setUse({ count: copies.length, size, total: usage, persisted });
    };
    look().catch((error: unknown) => console.warn(error));
    return () => {
      current = false;
    };
  }, [cache, present]);

  const ask = async () => {
    const persisted = await navigator.storage.persist();
    setRefused(!persisted);
    if (persisted) setUse((was) => was && { ...was, persisted });
  };

  return (
    <Card title={t('onThisDevice')}>
      {use && (
        <p>
          {use.count > 0
            ? t('copies', { n: use.count, size: formatBytes(use.size) })
            : t('noCopies')}
          {use.total !== undefined && ` ${t('usage', { used: formatBytes(use.total) })}`}
        </p>
      )}
      <p class={styles.help}>{t('copiesHelp')}</p>
      <div role="status" class={styles.keep}>
        {use && (
          <p>{use.persisted ? t('persisted') : refused ? t('refused') : t('mayBeDeleted')}</p>
        )}
        {use && !use.persisted && <Button onClick={() => void ask()}>{t('askToKeep')}</Button>}
      </div>
    </Card>
  );
}
