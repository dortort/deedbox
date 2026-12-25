import type { VNode } from 'preact';
import { navigate } from '../../shell/router.ts';
import { Banner } from '../../ui/Banner.tsx';
import { Button } from '../../ui/Button.tsx';
import { waiting } from './shares.ts';
import { t } from './strings.ts';

/** For somebody who left before the files were added, or whose phone has closed the app. */
export default function SharedBanner(): VNode | null {
  const [share] = waiting.value;
  if (!share) return null;
  return (
    <Banner
      action={<Button onClick={() => navigate(`/inbox/shared/${share.id}`)}>{t('review')}</Button>}
    >
      <p>{t('waiting', { n: share.files.length })}</p>
    </Banner>
  );
}
