import type { VNode } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import { formatInstant } from '../../i18n/format.ts';
import type { MadeLink } from '../../sharing/links.ts';
import { confirm } from '../../shell/dialogs.tsx';
import { Banner } from '../../ui/Banner.tsx';
import { Button, buttonClass } from '../../ui/Button.tsx';
import { Dialog } from '../../ui/Dialog.tsx';
import { Icon } from '../../ui/Icon.tsx';
import { copy } from '../../shell/clipboard.ts';
import { t } from './strings.ts';
import { mailto } from './texts.ts';
import styles from './links.module.css';

/** The link, and the only sight of its passphrase. */
export function Ready({ made, onClose }: { made: MadeLink; onClose: () => void }): VNode {
  const { emailFailed, link, passphrase } = made;
  const { enforcedBy, expiresAt, recipient, url } = link;
  const [isSafe, setSafe] = useState(passphrase === null);
  const startRef = useRef<HTMLParagraphElement>(null);
  // The button that had the focus is gone.
  useEffect(() => startRef.current?.focus(), []);

  const close = async () => {
    const leave = { title: t('closeTitle'), body: t('closeBody'), confirm: t('close') };
    if (isSafe || (await confirm({ ...leave, danger: true }))) onClose();
  };
  const date = formatInstant(expiresAt);

  return (
    <Dialog
      title={t('readyTitle')}
      onClose={() => void close()}
      actions={
        <Button variant="primary" onClick={() => void close()}>
          {t('done')}
        </Button>
      }
    >
      <div class={styles.stack}>
        <p ref={startRef} tabIndex={-1}>
          {recipient === null
            ? t(passphrase === null ? 'readyAnyone' : 'readyLocked', { date })
            : t('readyPerson', { date, email: recipient })}{' '}
          {t(enforcedBy === 'drive' ? 'endsDrive' : 'endsApp')}
        </p>
        {emailFailed && <Banner tone="warn">{t('emailFailed', { email: recipient ?? '' })}</Banner>}
        <section class={styles.secret} aria-labelledby="link-url">
          <h3 id="link-url">{t('linkFor')}</h3>
          <p class={styles.url}>{url}</p>
          <div class={styles.buttons}>
            <Button icon="copy" onClick={() => void copy(url)}>
              {t('copyLink')}
            </Button>
            <a class={buttonClass()} href={mailto(link)}>
              <Icon name="external" />
              {t('emailLink')}
            </a>
          </div>
        </section>
        {passphrase !== null && (
          <section class={styles.secret} aria-labelledby="link-passphrase">
            <h3 id="link-passphrase">{t('passphrase')}</h3>
            <p class={styles.passphrase}>{passphrase}</p>
            <p>{t('passphraseOnce')}</p>
            <div class={styles.buttons}>
              <Button
                icon="copy"
                onClick={() => void copy(passphrase).then((isCopied) => isCopied && setSafe(true))}
              >
                {t('copyPassphrase')}
              </Button>
            </div>
          </section>
        )}
      </div>
    </Dialog>
  );
}
