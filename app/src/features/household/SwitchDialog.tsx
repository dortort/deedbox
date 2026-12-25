import type { VNode } from 'preact';
import { useEffect, useState } from 'preact/hooks';
import { useApp } from '../../app.ts';
import { formatRelative } from '../../i18n/format.ts';
import { useHouseholds } from '../../shell/households.ts';
import { navigate } from '../../shell/router.ts';
import { Badge } from '../../ui/Badge.tsx';
import { Button } from '../../ui/Button.tsx';
import { Dialog } from '../../ui/Dialog.tsx';
import { Icon } from '../../ui/Icon.tsx';
import { Spinner } from '../../ui/Spinner.tsx';
import type { OpenVault, VaultRef } from '../../vault/open.ts';
import { householdsHere, householdsInDrive } from './known.ts';
import type { KnownHousehold } from './known.ts';
import { t } from './strings.ts';
import styles from './household.module.css';

const ROLES: Record<VaultRef['role'], () => string> = {
  owner: () => t('roleOwner'),
  full: () => t('roleFull'),
  partial: () => t('rolePartial'),
};

export default function SwitchDialog(p: {
  vault: OpenVault | null;
  close: (result: null) => void;
}): VNode {
  const { vault, close } = p;
  const app = useApp();
  const households = useHouseholds();
  const [list, setList] = useState<readonly KnownHousehold[]>([]);
  const [state, setState] = useState<'looking' | 'done' | 'failed'>('looking');

  useEffect(() => {
    let current = true;
    const load = async () => {
      const here = await householdsHere(app);
      if (current) setList(here);
      // Without a session, asking would wait for one.
      if (app.auth.state.peek().status !== 'active') throw new Error('no session');
      const all = await householdsInDrive(app);
      if (current) setList(all);
    };
    load().then(
      () => current && setState('done'),
      (error: unknown) => {
        console.warn(error);
        if (current) setState('failed');
      },
    );
    return () => {
      current = false;
    };
  }, [app]);

  const open = (ref: VaultRef) => {
    close(null);
    if (ref.id === vault?.id) return;
    navigate('/');
    void households.open(ref);
  };
  const create = () => {
    close(null);
    navigate('/');
    void households.startCreating();
  };

  return (
    <Dialog
      title={t('switch')}
      onClose={() => close(null)}
      actions={
        <Button icon="add" onClick={create}>
          {t('createAnother')}
        </Button>
      }
    >
      <ul class={styles.households}>
        {list.map(({ ref, lastOpenedAt }) => {
          const role = ROLES[ref.role]();
          const isCurrent = ref.id === vault?.id;
          const when = lastOpenedAt && formatRelative(lastOpenedAt, app.clock.now());
          return (
            <li key={ref.id}>
              <button
                type="button"
                class={styles.household}
                aria-current={isCurrent || undefined}
                onClick={() => open(ref)}
              >
                <span class={styles.name}>{ref.name}</span>
                <span class={styles.role}>
                  {when && !isCurrent ? t('switchOpened', { role, when }) : role}
                </span>
                <span class={styles.mark}>
                  {isCurrent ? (
                    <Badge tone="accent">{t('current')}</Badge>
                  ) : (
                    <Icon name="chevron-right" />
                  )}
                </span>
              </button>
            </li>
          );
        })}
      </ul>
      {state === 'looking' && <Spinner label={t('switchLooking')} />}
      {state === 'failed' && <p role="status">{t('switchFailed')}</p>}
    </Dialog>
  );
}
