import type { VNode } from 'preact';
import type { SlotProps } from '../../feature.ts';
import { setOffer } from '../../reminders/calendar.ts';
import { t } from '../../reminders/calendar/strings.ts';
import { attempt } from '../../shell/attempt.ts';
import { Button } from '../../ui/Button.tsx';
import { TurnOn } from './TurnOn.tsx';

export default function OfferCard(p: SlotProps['home.card']): VNode {
  const { app, id } = p.vault;
  return (
    <TurnOn vault={p.vault}>
      <Button variant="quiet" onClick={() => void attempt(() => setOffer(app, id, 'hidden'))}>
        {t('notNow')}
      </Button>
    </TurnOn>
  );
}
