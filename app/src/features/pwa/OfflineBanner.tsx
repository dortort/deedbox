import type { VNode } from 'preact';
import { Banner } from '../../ui/Banner.tsx';
import { t } from './strings.ts';

export default function OfflineBanner(): VNode {
  return <Banner tone="warn">{t('offline')}</Banner>;
}
