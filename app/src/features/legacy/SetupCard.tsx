import type { VNode } from 'preact';
import { useRef, useState } from 'preact/hooks';
import { formatInstant } from '../../i18n/format.ts';
import type { Designee } from '../../legacy/designee.ts';
import { INACTIVE_ACCOUNT_MANAGER, monthsText, WAITS } from '../../legacy/kit/document.ts';
import { attempt } from '../../shell/attempt.ts';
import { Link } from '../../shell/router.ts';
import { toast } from '../../shell/toasts.tsx';
import { Badge } from '../../ui/Badge.tsx';
import { Banner } from '../../ui/Banner.tsx';
import { Button, buttonClass } from '../../ui/Button.tsx';
import { Card } from '../../ui/Card.tsx';
import { Checkbox } from '../../ui/Checkbox.tsx';
import { Icon } from '../../ui/Icon.tsx';
import { Select } from '../../ui/Select.tsx';
import type { OpenVault } from '../../vault/open.ts';
import { confirmSetup } from './setup.ts';
import { t } from './strings.ts';
import styles from './legacy.module.css';

interface Step {
  label: string;
  help: string;
}

function stepsFor(isShared: boolean, { member }: Designee): Step[] {
  const { email } = member;
  const name = member.name || email;
  if (isShared) {
    return [
      { label: t('stepMember', { name }), help: t('stepMemberHelp', { email }) },
      { label: t('stepAdmin'), help: t('stepAdminHelp') },
    ];
  }
  return [
    { label: t('stepWait'), help: t('stepWaitHelp') },
    { label: t('stepPerson', { name }), help: t('stepPersonHelp', { email }) },
    { label: t('stepDrive'), help: t('stepDriveHelp') },
    { label: t('stepKeep'), help: t('stepKeepHelp') },
  ];
}

export function SetupCard(p: { vault: OpenVault; designee: Designee | null }): VNode {
  const { designee, vault } = p;
  const isShared = vault.driveId !== null;
  const [isOpen, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const isDone = Boolean(designee?.agreement.confirmedAt) && !isOpen;
  // The button that was pressed goes away and would take the focus with it.
  const turn = (open: boolean) => {
    setOpen(open);
    ref.current?.focus();
  };
  return (
    <Card title={t(isShared ? 'setupShared' : 'setup')}>
      <div ref={ref} tabIndex={-1} class={styles.stack}>
        {!designee ? (
          <p class={styles.muted}>{t('first')}</p>
        ) : isDone ? (
          <Done {...{ designee, vault }} onAgain={() => turn(true)} />
        ) : (
          <Steps key={designee.member.email} {...{ designee, vault }} onDone={() => turn(false)} />
        )}
      </div>
    </Card>
  );
}

function Done(p: { vault: OpenVault; designee: Designee; onAgain: () => void }): VNode {
  const { agreement, member } = p.designee;
  const { confirmedAt, waitMonths } = agreement;
  const { email, expiresAt, name, role } = member;
  const isShared = p.vault.driveId !== null;
  const staysIn = role === 'full' && expiresAt === null;
  const date = formatInstant(confirmedAt ?? '');
  return (
    <>
      <div class={styles.buttons}>
        <Badge tone="ok">{t('isSetUp')}</Badge>
      </div>
      <p>
        {waitMonths === null
          ? t('setUpShared', { date })
          : t('setUpOn', { date, wait: monthsText(waitMonths) })}
      </p>
      {isShared && !staysIn && (
        <Banner
          tone="warn"
          action={
            <Link href="/people" class={buttonClass()}>
              {t('openPeople')}
            </Link>
          }
        >
          {t('cannotGoOn', { name: name || email })}
        </Banner>
      )}
      <div class={styles.buttons}>
        <Button disabled={!p.vault.editable.value} onClick={p.onAgain}>
          {t('again')}
        </Button>
      </div>
    </>
  );
}

function Steps(p: { vault: OpenVault; designee: Designee; onDone: () => void }): VNode {
  const { designee, vault } = p;
  const isShared = vault.driveId !== null;
  const steps = stepsFor(isShared, designee);
  const [ticked, setTicked] = useState<readonly number[]>([]);
  const [wait, setWait] = useState(String(designee.agreement.waitMonths ?? ''));
  const [isTried, setTried] = useState(false);
  const [isBusy, setBusy] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const isWaitMissing = !isShared && wait === '';
  const isTickMissing = ticked.length < steps.length;

  const confirm = async () => {
    setTried(true);
    if (isTickMissing || isWaitMissing) {
      ref.current?.querySelector<HTMLElement>('input:not(:checked), select')?.focus();
      return;
    }
    setBusy(true);
    const isSaved = await attempt(
      () => confirmSetup(vault, isShared ? null : Number(wait)),
      t('failed'),
    );
    setBusy(false);
    if (!isSaved) return;
    toast(t('didSetUp'));
    p.onDone();
  };

  return (
    <div ref={ref} class={styles.stack}>
      {!isShared && <p>{t('setupIntro')}</p>}
      <div class={styles.buttons}>
        {isShared ? (
          <Link href="/people" class={buttonClass()}>
            {t('openPeople')}
          </Link>
        ) : (
          <a
            class={buttonClass()}
            href={INACTIVE_ACCOUNT_MANAGER}
            target="_blank"
            rel="noopener noreferrer"
          >
            <Icon name="external" />
            {t('openManager')}
            <span class="visually-hidden"> {t('opensTab')}</span>
          </a>
        )}
      </div>
      <ol class={styles.steps}>
        {steps.map(({ help, label }, i) => (
          <li key={i}>
            <Checkbox
              label={label}
              help={help}
              checked={ticked.includes(i)}
              onChange={(on) =>
                setTicked(on ? [...ticked, i] : ticked.filter((other) => other !== i))
              }
            />
          </li>
        ))}
      </ol>
      {!isShared && (
        <div class={styles.wait}>
          <Select
            label={t('wait')}
            required
            value={wait}
            options={WAITS.map((n) => ({ value: String(n), label: monthsText(n) }))}
            error={isTried && isWaitMissing ? t('waitNeeded') : null}
            onChange={setWait}
          />
        </div>
      )}
      {isTried && isTickMissing && (
        <p role="alert" class={styles.problem}>
          {t('ticksNeeded')}
        </p>
      )}
      <div class={styles.buttons}>
        <Button
          variant="primary"
          icon="check"
          busy={isBusy}
          disabled={!vault.editable.value}
          onClick={() => void confirm()}
        >
          {t('setUp')}
        </Button>
      </div>
    </div>
  );
}
