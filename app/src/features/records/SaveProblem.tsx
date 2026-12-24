import type { VNode } from 'preact';
import { LockedFields } from '../../core/errors.ts';
import { Banner } from '../../ui/Banner.tsx';
import { Button } from '../../ui/Button.tsx';
import type { Drafts } from './drafts.ts';
import { t } from './strings.ts';

export function SaveProblem(p: { drafts: Drafts }): VNode | null {
  const error = p.drafts.error.value;
  if (error === null) return null;
  return (
    <Banner
      tone="danger"
      action={<Button onClick={() => void p.drafts.flush()}>{t('tryAgain')}</Button>}
    >
      {error instanceof LockedFields ? t('saveLocked') : t('saveFailed')}
    </Banner>
  );
}
