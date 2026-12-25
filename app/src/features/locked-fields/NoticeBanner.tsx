import type { VNode } from 'preact';
import type { SlotProps } from '../../feature.ts';
import { attempt } from '../../shell/attempt.ts';
import { focusHeading } from '../../shell/Screen.tsx';
import { Banner } from '../../ui/Banner.tsx';
import { Button } from '../../ui/Button.tsx';
import type { OpenVault } from '../../vault/open.ts';
import { noticeOf, turnDownKey } from './notices.ts';
import { makeNewKey } from './setup.ts';
import { t } from './strings.ts';
import { overtaken } from './work.ts';
import { WorkProgress } from './WorkProgress.tsx';
import styles from './locked-fields.module.css';

/** The button that was pressed goes with the banner. */
const leave = () => focusHeading(document.querySelector('main h1'));

async function turnDown(vault: OpenVault): Promise<void> {
  if (await attempt(() => turnDownKey(vault))) leave();
}

export default function NoticeBanner({ vault }: SlotProps['banner']): VNode | null {
  if (!vault) return null;
  const notice = noticeOf(vault);
  switch (notice) {
    case 'overtaken':
    case 'overtakenPassphrase':
      return (
        <Banner
          tone="warn"
          onDismiss={() => {
            overtaken.value = null;
            leave();
          }}
        >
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
          onDismiss={() => void turnDown(vault)}
        >
          {t('outside')}
        </Banner>
      );
    case null:
      return null;
  }
}
