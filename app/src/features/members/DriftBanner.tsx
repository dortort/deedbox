import type { VNode } from 'preact';
import type { SlotProps } from '../../feature.ts';
import { driftOf } from '../../sharing/drift/state.ts';
import { Link } from '../../shell/router.ts';
import { Banner } from '../../ui/Banner.tsx';
import { buttonClass } from '../../ui/Button.tsx';
import { t } from './strings.ts';

export default function DriftBanner({ vault }: SlotProps['banner']): VNode | null {
  if (!vault) return null;
  return (
    <Banner
      tone="warn"
      action={
        <Link href="/people" class={buttonClass()}>
          {t('review')}
        </Link>
      }
    >
      <p>{t('banner', { n: driftOf(vault).value.length })}</p>
    </Banner>
  );
}
