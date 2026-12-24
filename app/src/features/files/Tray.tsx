import type { VNode } from 'preact';
import { useState } from 'preact/hooks';
import { useApp } from '../../app.ts';
import { route } from '../../shell/router.ts';
import { isActive, queue } from '../../uploads/queue.ts';
import { IconButton } from '../../ui/IconButton.tsx';
import { Icon } from '../../ui/Icon.tsx';
import { Progress } from '../../ui/Progress.tsx';
import { checking } from './checking.ts';
import { dropTarget } from './drop.ts';
import { placeOf } from './places.ts';
import { t } from './strings.ts';
import { UploadList } from './UploadList.tsx';
import styles from './add.module.css';

/** On every screen: where dragged files would go, and the files on their way. */
export default function Tray(): VNode {
  const vault = useApp().vault.value;
  const dest = dropTarget.value;
  return (
    <>
      {vault && dest && (
        <div class={styles.overlay} data-floating>
          <p>
            <Icon name="upload" />
            {t('dropTo', { place: placeOf(vault, dest) })}
          </p>
        </div>
      )}
      {/* The screen for adding files has a list of its own. */}
      {route.value.path !== '/add' && <Uploads />}
    </>
  );
}

function Uploads(): VNode | null {
  const [isOpen, setOpen] = useState(false);
  const items = queue.value;
  const active = items.filter(isActive);
  const failed = items.filter(({ status }) => status === 'failed');
  if (active.length + failed.length + checking.value === 0) return null;

  const total = items.reduce((sum, { size }) => sum + size, 0);
  const sent = items.reduce((sum, item) => sum + item.sent, 0);
  const isPaused = active.some(({ status }) => status === 'paused');
  const adding = isPaused ? t('paused') : t('adding', { n: active.length });
  return (
    <section class={styles.tray} data-floating aria-label={t('uploads')}>
      <div class={styles.trayHead}>
        {active.length > 0 ? (
          <Progress label={adding} value={sent} max={total || 1} />
        ) : checking.value > 0 ? (
          <Progress label={t('checking', { n: checking.value })} />
        ) : (
          <p role="alert">{t('failed', { n: failed.length })}</p>
        )}
        <IconButton
          icon={isOpen ? 'down' : 'up'}
          label={t('showUploads')}
          aria-expanded={isOpen}
          onClick={() => setOpen(!isOpen)}
        />
      </div>
      {isOpen && <UploadList items={items} />}
    </section>
  );
}
