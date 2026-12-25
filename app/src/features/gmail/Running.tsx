import type { VNode } from 'preact';
import type { Progress as Importing } from '../../gmail/progress.ts';
import { t } from '../../gmail/strings.ts';
import { Progress } from '../../ui/Progress.tsx';

/** How far the import from one account is. */
export function Running({ of: { done, email, total } }: { of: Importing }): VNode {
  if (total === null) return <Progress label={t('searching', { email })} />;
  return (
    <Progress label={t('progress', { email, done, total })} value={done} max={Math.max(total, 1)} />
  );
}
