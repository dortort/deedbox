import type { VNode } from 'preact';
import type { SlotProps } from '../../feature.ts';
import { attempt } from '../../shell/attempt.ts';
import { Button } from '../../ui/Button.tsx';
import { turnDownOffer } from './notices.ts';
import { setUp } from './setup.ts';
import { t } from './strings.ts';
import styles from './locked-fields.module.css';

export default function OfferCard({ vault }: SlotProps['page.section']): VNode {
  const turnDown = async () => {
    // The card goes away and would take the focus with it.
    if (await attempt(() => turnDownOffer(vault))) document.querySelector('h1')?.focus();
  };
  return (
    <div class={styles.stack}>
      <p>{t('offerBody')}</p>
      <div class={styles.buttons}>
        <Button variant="primary" icon="lock" onClick={() => setUp(vault)}>
          {t('setUp')}
        </Button>
        <Button variant="quiet" onClick={() => void turnDown()}>
          {t('notNow')}
        </Button>
      </div>
    </div>
  );
}
