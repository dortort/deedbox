import type { ComponentChildren, VNode } from 'preact';
import { useApp } from '../app.ts';
import { Banner } from '../ui/Banner.tsx';
import { Button, buttonClass } from '../ui/Button.tsx';
import { EmptyState } from '../ui/EmptyState.tsx';
import { Icon } from '../ui/Icon.tsx';
import type { IconName } from '../ui/Icon.tsx';
import type { VaultRef } from '../vault/open.ts';
import { householdName, useHouseholds } from './households.ts';
import type { Phase } from './households.ts';
import { Link } from './router.ts';
import { ScreenMark } from './Screen.tsx';
import { t } from './strings.ts';
import styles from './screens.module.css';

/** One heading, one explanation and what to do next. */
function Notice(p: {
  id: string;
  title: string;
  icon: IconName;
  children: ComponentChildren;
  action?: ComponentChildren;
}): VNode {
  return (
    <>
      <h1>{p.title}</h1>
      <EmptyState icon={p.icon} action={p.action}>
        {p.children}
      </EmptyState>
      <ScreenMark id={p.id} title={p.title} />
    </>
  );
}

function HomeLink(): VNode {
  return (
    <Link href="/" class={buttonClass()}>
      {t('goHome')}
    </Link>
  );
}

export function NotFound(p: { path: string }): VNode {
  return (
    <Notice id={p.path} title={t('notFound')} icon="search" action={<HomeLink />}>
      <p>{t('notFoundHelp')}</p>
    </Notice>
  );
}

export function NotShared(p: { path: string }): VNode {
  return (
    <Notice id={p.path} title={t('notShared')} icon="lock" action={<HomeLink />}>
      <p>{t('notSharedHelp')}</p>
    </Notice>
  );
}

/** Stands at the home address until a feature has a screen for it. */
export function Ready(): VNode {
  const vault = useApp().vault.value;
  const link = vault && vault.role !== 'partial' ? vault.model.item(vault.id)?.webViewLink : null;
  return (
    <Notice
      id="/"
      title={vault ? householdName(vault) : ''}
      icon="check"
      action={
        link && (
          <a href={link} target="_blank" rel="noopener" class={buttonClass()}>
            <Icon name="external" />
            {t('openInDrive')}
          </a>
        )
      }
    >
      <p>{t('readyHelp')}</p>
    </Notice>
  );
}

function HouseholdList(p: { vaults: readonly VaultRef[] }): VNode {
  const households = useHouseholds();
  const roles = { owner: t('roleOwner'), full: t('roleFull'), partial: t('rolePartial') };
  return (
    <ul class={styles.list}>
      {p.vaults.map((ref) => (
        <li key={ref.id}>
          <button type="button" class={styles.household} onClick={() => void households.open(ref)}>
            <span class={styles.name}>{ref.name}</span>
            <span class={styles.role}>{roles[ref.role]}</span>
            <Icon name="chevron-right" />
          </button>
        </li>
      ))}
    </ul>
  );
}

function CreateAnother(): VNode {
  const households = useHouseholds();
  return (
    <Button icon="add" onClick={() => households.startCreating()}>
      {t('createAnother')}
    </Button>
  );
}

export function ChooseHousehold(p: { vaults: readonly VaultRef[] }): VNode {
  return (
    <>
      <h1>{t('chooseHousehold')}</h1>
      {p.vaults.length > 1 && <p>{t('chooseHouseholdHelp')}</p>}
      <HouseholdList vaults={p.vaults} />
      <div>
        <CreateAnother />
      </div>
      <ScreenMark id="choose" title={t('chooseHousehold')} />
    </>
  );
}

export function HouseholdMissing(p: Extract<Phase, { kind: 'missing' }>): VNode {
  const households = useHouseholds();
  return (
    <>
      <h1>{t('missing')}</h1>
      {p.name && <p>{t('missingNamed', { name: p.name })}</p>}
      <p>{t('missingHelp')}</p>
      {p.vaults.length > 0 && <HouseholdList vaults={p.vaults} />}
      <div class={styles.buttons}>
        <Button variant="primary" icon="refresh" onClick={() => void households.retry()}>
          {t('lookAgain')}
        </Button>
        <CreateAnother />
        <Button variant="quiet" onClick={() => void households.signOut()}>
          {t('useOtherAccount')}
        </Button>
      </div>
      <ScreenMark id="missing" title={t('missing')} />
    </>
  );
}

export function OpenFailed(p: { offline: boolean }): VNode {
  const households = useHouseholds();
  return (
    <>
      <h1>{t('openFailed')}</h1>
      <Banner tone="warn">{p.offline ? t('openFailedOffline') : t('openFailedHelp')}</Banner>
      <div class={styles.buttons}>
        <Button variant="primary" onClick={() => void households.retry()}>
          {t('tryAgain')}
        </Button>
        <Button variant="quiet" onClick={() => void households.choose()}>
          {t('chooseHousehold')}
        </Button>
      </div>
      <ScreenMark id="failed" title={t('openFailed')} />
    </>
  );
}
