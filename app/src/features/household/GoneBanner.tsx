import type { VNode } from 'preact';
import type { SlotProps } from '../../feature.ts';
import { forgetHousehold } from '../../household/delete.ts';
import { confirm } from '../../shell/dialogs.tsx';
import { useHouseholds } from '../../shell/households.ts';
import { navigate } from '../../shell/router.ts';
import { Banner } from '../../ui/Banner.tsx';
import { Button } from '../../ui/Button.tsx';
import { t } from './strings.ts';

/** After the folder was trashed in Drive or by Deedbox on another device. */
export default function GoneBanner(p: SlotProps['banner']): VNode | null {
  const { vault } = p;
  const households = useHouseholds();
  if (!vault) return null;
  const close = async () => {
    const n = await vault.app.cache.unsent(vault.id);
    if (n > 0) {
      const isSure = await confirm({
        title: t('closeTitle'),
        body: <p>{t('closeLoses', { n })}</p>,
        confirm: t('closeAnyway'),
        danger: true,
      });
      if (!isSure) return;
    }
    await forgetHousehold(vault.app, vault.id);
    navigate('/', { replace: true });
    await households.choose();
  };
  return (
    <Banner tone="warn" action={<Button onClick={() => void close()}>{t('close')}</Button>}>
      <p>{t('gone')}</p>
    </Banner>
  );
}
