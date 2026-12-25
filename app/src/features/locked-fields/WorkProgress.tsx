import type { VNode } from 'preact';
import { Progress } from '../../ui/Progress.tsx';
import type { OpenVault } from '../../vault/open.ts';
import { t } from './strings.ts';
import { areOn, work } from './work.ts';

export function WorkProgress({ vault }: { vault: OpenVault }): VNode | null {
  const now = work.value;
  if (!now) return null;
  if (now.step === 'confirm') return <Progress label={t('confirming')} />;
  const { done, total } = now;
  return <Progress label={t(areOn(vault) ? 'locking' : 'restoring')} value={done} max={total} />;
}
