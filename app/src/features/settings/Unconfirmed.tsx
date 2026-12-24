import type { VNode } from 'preact';
import { Button, buttonClass } from '../../ui/Button.tsx';
import { Dialog } from '../../ui/Dialog.tsx';
import { t } from './strings.ts';

const PERMISSIONS = 'https://myaccount.google.com/permissions';

/** Google's library reports success even when the browser blocked its request. */
export default function Unconfirmed(p: { close: (result: null) => void }): VNode {
  return (
    <Dialog
      title={t('unconfirmed')}
      size="small"
      onClose={() => p.close(null)}
      actions={
        <>
          <Button onClick={() => p.close(null)}>{t('close')}</Button>
          <a class={buttonClass('primary')} href={PERMISSIONS} target="_blank" rel="noreferrer">
            {t('googlePermissions')}
          </a>
        </>
      }
    >
      <p>{t('unconfirmedHelp')}</p>
    </Dialog>
  );
}
