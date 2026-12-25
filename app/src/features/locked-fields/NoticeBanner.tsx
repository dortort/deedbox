import type { VNode } from 'preact';
import type { SlotProps } from '../../feature.ts';
import { attempt } from '../../shell/attempt.ts';
import { Banner } from '../../ui/Banner.tsx';
import { Button } from '../../ui/Button.tsx';
import { noticeOf, turnDownKey } from './notices.ts';
import { makeNewKey } from './setup.ts';
import { t } from './strings.ts';
import { overtaken } from './work.ts';
import { WorkProgress } from './WorkProgress.tsx';
import styles from './locked-fields.module.css';

export default function NoticeBanner({ vault }: SlotProps['banner']): VNode | null {
  if (!vault) return null;
  const notice = noticeOf(vault);
  switch (notice) {
    case 'overtaken':
    case 'overtakenPassphrase':
      return (
        <Banner tone="warn" onDismiss={() => (overtaken.value = null)}>
          {t(notice)}
        </Banner>
      );
    case 'working':
      return (
        <Banner>
          <div class={styles.stack}>
            <WorkProgress vault={vault} />
            <p>{t('wide')}</p>
          </div>
        </Banner>
      );
    case 'outside':
      return (
        <Banner
          tone="warn"
          action={<Button onClick={() => makeNewKey(vault)}>{t('keyTitle')}</Button>}
          onDismiss={() => void attempt(() => turnDownKey(vault))}
        >
          {t('outside')}
        </Banner>
      );
    case null:
      return null;
  }
}
