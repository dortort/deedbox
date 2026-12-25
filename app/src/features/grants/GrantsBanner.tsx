import type { VNode } from 'preact';
import { useState } from 'preact/hooks';
import type { SlotProps } from '../../feature.ts';
import { listedIn, missingGrants, requestGrants } from '../../sharing/manifests.ts';
import { placesOf } from '../../sharing/places.ts';
import { attempt } from '../../shell/attempt.ts';
import { openDialog } from '../../shell/dialogs.tsx';
import { useHouseholds } from '../../shell/households.ts';
import { toast } from '../../shell/toasts.tsx';
import { Banner } from '../../ui/Banner.tsx';
import { Button } from '../../ui/Button.tsx';
import type { OpenVault } from '../../vault/open.ts';
import { hasOutgrown } from './opening.ts';
import { t } from './strings.ts';

/** The same for everybody, the owner included: whatever others have added has to be picked once. */
function Missing(p: { vault: OpenVault; ids: string[] }): VNode {
  const { vault, ids } = p;
  const households = useHouseholds();
  const [busy, setBusy] = useState(false);

  const give = async (request: () => Promise<number>) => {
    setBusy(true);
    await attempt(async () => {
      const n = await request();
      if (n > 0) toast(t('given', { n }));
      if (hasOutgrown(vault)) {
        const { id, driveId } = vault;
        const name = vault.model.item(id)?.name ?? '';
        await households.open({ id, name, driveId, role: 'full' });
      }
    }, t('failed'));
    setBusy(false);
  };
  const pick = () => give(async () => (await requestGrants(vault, ids)).granted.length);
  const help = async () => {
    const places = placesOf(listedIn(vault), ids);
    const chosen = await openDialog(() => import('../../sharing/GrantHelp.tsx'), {
      places,
      titleOf: (pageId: string) => vault.model.pages.peek().get(pageId)?.title,
    });
    if (chosen !== 'browse') return;
    const parent = places.find(({ kind }) => kind !== 'file')?.id ?? 'root';
    await give(async () => {
      const picked = await vault.app.picker.pick({ kind: 'browse', parent });
      return (await vault.feed.ingest(picked)).found.length;
    });
  };
  return (
    <Banner
      action={
        <>
          <Button variant="quiet" onClick={() => void help()}>
            {t('help')}
          </Button>
          <Button variant="primary" busy={busy} onClick={() => void pick()}>
            {t('allow')}
          </Button>
        </>
      }
    >
      <p>
        <strong>{t('need', { n: ids.length })}</strong> {t('needWhy')}
      </p>
    </Banner>
  );
}

export default function GrantsBanner({ vault }: SlotProps['banner']): VNode | null {
  const ids = vault ? missingGrants(vault).value : [];
  return vault && ids.length > 0 ? <Missing vault={vault} ids={ids} /> : null;
}
