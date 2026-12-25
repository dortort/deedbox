import type { VNode } from 'preact';
import { useRef } from 'preact/hooks';
import { useApp } from '../../app.ts';
import { designeeOf, reviewIsDue } from '../../legacy/designee.ts';
import type { Designee } from '../../legacy/designee.ts';
import { attempt } from '../../shell/attempt.ts';
import { confirm, openDialog } from '../../shell/dialogs.tsx';
import { Link } from '../../shell/router.ts';
import { toast } from '../../shell/toasts.tsx';
import { Badge } from '../../ui/Badge.tsx';
import { Banner } from '../../ui/Banner.tsx';
import { Button } from '../../ui/Button.tsx';
import { Card } from '../../ui/Card.tsx';
import type { OpenVault } from '../../vault/open.ts';
import { KitCard } from './KitCard.tsx';
import { confirmSetup, remove } from './setup.ts';
import { SetupCard } from './SetupCard.tsx';
import { t } from './strings.ts';
import styles from './legacy.module.css';

export default function Legacy(): VNode {
  const vault = useApp().vault.value;
  return (
    <div class={styles.screen}>
      <header class={styles.header}>
        <h1>{t('title')}</h1>
        <p class={styles.muted}>{t(vault && vault.driveId !== null ? 'introShared' : 'intro')}</p>
      </header>
      {vault && (vault.role === 'owner' ? <Arranging vault={vault} /> : <Told vault={vault} />)}
    </div>
  );
}

const nameOf = ({ member }: Designee) => member.name || member.email;

function Arranging({ vault }: { vault: OpenVault }): VNode {
  const designee = designeeOf(vault);
  return (
    <>
      {!vault.editable.value && <p class={styles.muted}>{t('readOnly')}</p>}
      {designee && reviewIsDue(vault) && <Review {...{ designee, vault }} />}
      <Who {...{ designee, vault }} />
      <SetupCard {...{ designee, vault }} />
      {designee && <KitCard {...{ designee, vault }} />}
      <Know vault={vault} />
    </>
  );
}

function Review({ designee, vault }: { vault: OpenVault; designee: Designee }): VNode {
  const name = nameOf(designee);
  const again = async () => {
    const isSaved = await attempt(
      () => confirmSetup(vault, designee.agreement.waitMonths),
      t('failed'),
    );
    if (!isSaved) return;
    toast(t('confirmedAgain'));
    // The button goes away and would take the focus with it.
    document.querySelector<HTMLElement>('h1')?.focus();
  };
  return (
    <Banner
      tone="warn"
      action={
        <Button disabled={!vault.editable.value} onClick={() => void again()}>
          {t('stillRight')}
        </Button>
      }
    >
      {t(vault.driveId === null ? 'review' : 'reviewShared', { name })}
    </Banner>
  );
}

function Person({ designee, vault }: { vault: OpenVault; designee: Designee }): VNode {
  const { email, name, pageId, role } = designee.member;
  const page = vault.model.pages.value.get(pageId ?? '');
  return (
    <div class={styles.person}>
      <p class={styles.name}>
        <span>{nameOf(designee)}</span>
        <Badge tone={role === 'full' ? 'ok' : 'neutral'}>
          {t(role === 'full' ? 'full' : role === 'partial' ? 'partial' : 'noAccess')}
        </Badge>
      </p>
      {name && <p class={styles.muted}>{email}</p>}
      {page && (
        <p>
          <Link href={`/p/${page.id}`}>{t('record')}</Link>
        </p>
      )}
    </div>
  );
}

function Who({ designee, vault }: { vault: OpenVault; designee: Designee | null }): VNode {
  const ref = useRef<HTMLDivElement>(null);
  const isReadOnly = !vault.editable.value;
  const edit = async () => {
    const isSaved = await openDialog(() => import('./DesigneeDialog.tsx'), { vault, designee });
    // The button to name somebody is another one from then on.
    if (isSaved && !designee) ref.current?.focus();
  };
  const takeAway = async (gone: Designee) => {
    const name = nameOf(gone);
    const isSure = await confirm({
      title: t('removeTitle', { name }),
      body: <p>{t(vault.driveId === null ? 'removeBody' : 'removeShared', { name })}</p>,
      confirm: t('remove'),
      danger: true,
    });
    if (!isSure || !(await attempt(() => remove(vault), t('failed')))) return;
    toast(t('removed', { name }));
    ref.current?.focus();
  };
  return (
    <Card title={t('who')}>
      <div ref={ref} tabIndex={-1} class={styles.stack}>
        {designee ? <Person {...{ designee, vault }} /> : <p>{t('nobody')}</p>}
        <div class={styles.buttons}>
          {designee ? (
            <>
              <Button icon="edit" disabled={isReadOnly} onClick={() => void edit()}>
                {t('change')}
              </Button>
              <Button variant="quiet" disabled={isReadOnly} onClick={() => void takeAway(designee)}>
                {t('remove')}
              </Button>
            </>
          ) : (
            <Button variant="primary" icon="add" disabled={isReadOnly} onClick={() => void edit()}>
              {t('name')}
            </Button>
          )}
        </div>
      </div>
    </Card>
  );
}

function Know({ vault }: { vault: OpenVault }): VNode {
  const isLocked = vault.model.locked.value;
  const facts =
    vault.driveId === null
      ? ([
          'knowCopy',
          'knowAll',
          'knowOthers',
          ...(isLocked ? (['knowLocked'] as const) : []),
          'knowDeleted',
          'knowNow',
          'knowPersonal',
        ] as const)
      : (['knowSharedStays', ...(isLocked ? (['knowSharedLocked'] as const) : [])] as const);
  return (
    <Card title={t('know')}>
      <ul class={styles.facts}>
        {facts.map((fact) => (
          <li key={fact}>{t(fact)}</li>
        ))}
      </ul>
    </Card>
  );
}

/** For full members, who can read in the roster who was named. */
function Told({ vault }: { vault: OpenVault }): VNode {
  const designee = designeeOf(vault);
  return (
    <Card title={t('who')}>
      <div class={styles.stack}>
        {designee ? <Person {...{ designee, vault }} /> : <p>{t('nobodyByOwner')}</p>}
        {designee?.member.role === 'legacy' && <p>{t('toldByOwner')}</p>}
        <p class={styles.muted}>{t(vault.driveId === null ? 'onlyOwner' : 'onlyOwnerShared')}</p>
      </div>
    </Card>
  );
}
