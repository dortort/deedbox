import type { VNode } from 'preact';
import type { History } from '../../activity/history.ts';
import { explain } from '../../shell/attempt.ts';
import { Banner } from '../../ui/Banner.tsx';
import { Button } from '../../ui/Button.tsx';
import { t } from './strings.ts';

export function Failed({ history }: { history: History }): VNode | null {
  const error = history.error.value;
  if (error === null) return null;
  return (
    <Banner
      tone="warn"
      action={<Button onClick={() => void history.refresh()}>{t('tryAgain')}</Button>}
    >
      {explain(error, t('failed'))}
    </Banner>
  );
}
