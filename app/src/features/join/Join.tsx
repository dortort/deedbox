import type { ComponentChildren, VNode } from 'preact';
import { useCallback, useEffect, useRef, useState } from 'preact/hooks';
import { useApp } from '../../app.ts';
import { openDialog } from '../../shell/dialogs.tsx';
import { useHouseholds } from '../../shell/households.ts';
import { navigate } from '../../shell/router.ts';
import { focusHeading } from '../../shell/Screen.tsx';
import { SignedIn } from '../../shell/SignedIn.tsx';
import { SignIn } from '../../shell/SignIn.tsx';
import { sameEmail } from '../../sharing/address.ts';
import { placesOf } from '../../sharing/places.ts';
import { t as tSharing } from '../../sharing/strings.ts';
import { SwitchAccount } from '../../sharing/SwitchAccount.tsx';
import { Banner } from '../../ui/Banner.tsx';
import { Button } from '../../ui/Button.tsx';
import { Icon } from '../../ui/Icon.tsx';
import { Progress } from '../../ui/Progress.tsx';
import { Spinner } from '../../ui/Spinner.tsx';
import { addPicked, lookAt, prepare } from './joining.ts';
import type { Invitation, Look } from './joining.ts';
import { t } from './strings.ts';
import styles from './Join.module.css';

/** As many as Google's window shows at once. */
const WINDOW = 100;

/** While the title stays or changes in place, the heading keeps the focus. */
function Notice(p: { title: string; children: ComponentChildren }): VNode {
  return (
    <div class={styles.screen}>
      <h1>{p.title}</h1>
      {p.children}
    </div>
  );
}

function Step(p: {
  n: number;
  title: string;
  state: 'done' | 'current' | 'later';
  children?: ComponentChildren;
}): VNode {
  const { n, state } = p;
  return (
    <li
      class={`${styles.step} ${styles[state]}`}
      aria-current={state === 'current' ? 'step' : undefined}
    >
      <span class={styles.mark} aria-hidden="true">
        {state === 'done' ? <Icon name="check" /> : n}
      </span>
      <h2>
        <span class="visually-hidden">{t('stepOf', { n })}: </span>
        {p.title}
        {state === 'done' && <span class="visually-hidden"> ({t('done')})</span>}
      </h2>
      {state === 'current' && <div class={styles.body}>{p.children}</div>}
    </li>
  );
}

/** For somebody who is signed in. Everything it shows can be found out again after a reload. */
function Steps(p: { manifestId: string; email: string; invitedAs: string | undefined }): VNode {
  const { manifestId, email, invitedAs } = p;
  const app = useApp();
  const households = useHouseholds();
  const wholeDrive = app.config.has('drive');
  const [look, setLook] = useState<Look | null>(null);
  const [busy, setBusy] = useState(false);
  const [entering, setEntering] = useState(false);
  const [problem, setProblem] = useState<'failed' | 'nothing' | null>(null);
  const stepRef = useRef<HTMLDivElement>(null);

  const run = useCallback(async (work: () => Promise<void>) => {
    setProblem(null);
    setBusy(true);
    try {
      await work();
    } catch (error) {
      console.warn(error);
      setProblem('failed');
    } finally {
      setBusy(false);
    }
  }, []);

  const enter = useCallback(
    async (invitation: Invitation) => {
      setEntering(true);
      try {
        await prepare(app, invitation);
      } catch (error) {
        setEntering(false);
        throw error;
      }
      // First, because this screen would otherwise start again inside the household.
      navigate('/', { replace: true });
      await households.open(invitation.ref);
    },
    [app, households],
  );

  const show = useCallback(
    async (next: Look) => {
      setLook(next);
      if (next.kind === 'invited' && (wholeDrive || next.invitation.missing.length === 0)) {
        await enter(next.invitation);
      }
    },
    [enter, wholeDrive],
  );

  const start = useCallback(
    () => run(async () => show(await lookAt(app, manifestId))),
    [app, manifestId, run, show],
  );
  useEffect(() => void start(), [start]);

  const stage = look?.kind === 'invited' ? 2 : 1;
  const lastStageRef = useRef(stage);
  useEffect(() => {
    // The button that had the focus went with its step.
    if (lastStageRef.current !== stage) {
      focusHeading(stepRef.current?.closest('li')?.querySelector('h2') ?? null);
    }
    lastStageRef.current = stage;
  }, [stage]);

  if (!look) {
    return (
      <Notice title={t('title')}>
        {problem === null ? (
          <Spinner label={t('loading')} />
        ) : (
          <Banner
            tone="danger"
            action={<Button onClick={() => void start()}>{t('tryAgain')}</Button>}
          >
            {t('failed')}
          </Banner>
        )}
      </Notice>
    );
  }
  if (entering) {
    return (
      <Notice title={t('title')}>
        <Spinner label={t('opening')} />
      </Notice>
    );
  }
  if (look.kind === 'no-invitation') {
    return (
      <Notice title={t('noInvitation')}>
        <p>{t('noInvitationHelp')}</p>
        <div class={styles.buttons}>
          <Button onClick={() => navigate('/', { replace: true })}>{t('goHome')}</Button>
        </div>
      </Notice>
    );
  }
  if (look.kind === 'other-person') {
    return (
      <Notice title={t('otherPerson')}>
        <p>{t('otherAddressHelp', { email })}</p>
        <SwitchAccount />
      </Notice>
    );
  }
  if (look.kind === 'out-of-reach' && wholeDrive) {
    return (
      <Notice title={t('outOfReach')}>
        <p>{t('outOfReachHelp', { email })}</p>
        <SwitchAccount />
      </Notice>
    );
  }

  const invitation = look.kind === 'invited' ? look.invitation : null;
  const missing = invitation?.missing ?? [];
  const pickInvitation = () =>
    run(async () => {
      const picked = await app.picker.pick({ kind: 'grant', fileIds: [manifestId] });
      if (picked.length === 0) setProblem('nothing');
      else await show(await lookAt(app, manifestId));
    });
  const pickItems = (from: Invitation, parent?: string) =>
    run(async () => {
      const picked = await app.picker.pick(
        parent === undefined
          ? { kind: 'grant', fileIds: from.missing }
          : { kind: 'browse', parent },
      );
      if (picked.length === 0) setProblem('nothing');
      else await show({ kind: 'invited', invitation: await addPicked(app, from, picked) });
    });
  const help = async (from: Invitation) => {
    const places = placesOf(from.entries, from.missing);
    const chosen = await openDialog(() => import('../../sharing/GrantHelp.tsx'), {
      places,
      titleOf: () => undefined,
    });
    const folder = places.find(({ kind }) => kind !== 'file')?.id;
    if (chosen === 'browse') await pickItems(from, folder ?? 'root');
  };
  const notice = problem && (
    <Banner tone={problem === 'failed' ? 'danger' : 'warn'}>
      <p>{problem === 'failed' ? t('failed') : tSharing('nothingChosen')}</p>
    </Banner>
  );
  const name = invitation?.ref.name;

  return (
    <Notice title={name ? t('joinNamed', { name }) : t('title')}>
      <p class={styles.intro}>{t('intro')}</p>
      <ol class={styles.steps}>
        <Step n={1} title={t('chooseTitle')} state={invitation ? 'done' : 'current'}>
          <p>{t('chooseHelp')}</p>
          {notice}
          <div class={styles.buttons}>
            <Button variant="primary" busy={busy} onClick={() => void pickInvitation()}>
              {t('choose')}
            </Button>
          </div>
          {problem === 'nothing' && (
            <>
              <p>{t('nothingShown', { email })}</p>
              <SwitchAccount
                variant="secondary"
                email={invitedAs === email ? undefined : invitedAs}
              />
            </>
          )}
        </Step>
        <Step n={2} title={t('allowTitle')} state={invitation ? 'current' : 'later'}>
          {invitation && (
            <div class={styles.body} ref={stepRef}>
              {missing.length < invitation.entries.length && (
                <Progress
                  label={t('progress', {
                    have: invitation.entries.length - missing.length,
                    all: invitation.entries.length,
                  })}
                  value={invitation.entries.length - missing.length}
                  max={invitation.entries.length}
                />
              )}
              <p>
                {t('allowHelp', { n: missing.length })}
                {missing.length > WINDOW && ` ${t('allowMany')}`}
              </p>
              {notice}
              <div class={styles.buttons}>
                <Button variant="primary" busy={busy} onClick={() => void pickItems(invitation)}>
                  {missing.length < invitation.entries.length ? t('allowRest') : t('allow')}
                </Button>
                {missing.length < invitation.entries.length && (
                  <Button onClick={() => void run(() => enter(invitation))}>{t('openNow')}</Button>
                )}
                <Button variant="quiet" onClick={() => void help(invitation)}>
                  {t('help')}
                </Button>
              </div>
            </div>
          )}
        </Step>
      </ol>
      <p class={styles.muted}>{t('later')}</p>
    </Notice>
  );
}

export default function Join(p: { params: Record<string, string>; query: URLSearchParams }): VNode {
  const app = useApp();
  const invitedAs = p.query.get('for') ?? undefined;
  const [acceptedAs, setAcceptedAs] = useState<string | null>(null);
  const state = app.auth.state.value;

  if (state.status === 'signed-out') {
    const intro = invitedAs ? t('signInIntroFor', { email: invitedAs }) : t('signInIntro');
    return <SignIn account={null} invited={{ title: t('title'), intro, email: invitedAs }} />;
  }
  const { email, memberId } = state.account;
  if (invitedAs !== undefined && !sameEmail(invitedAs, email) && acceptedAs !== memberId) {
    return (
      <Notice title={t('otherAddress', { email: invitedAs })}>
        <p>{t('otherAddressHelp', { email })}</p>
        <SwitchAccount email={invitedAs} />
        <div class={styles.buttons}>
          <Button variant="quiet" onClick={() => setAcceptedAs(memberId)}>
            {t('continueAs', { email })}
          </Button>
        </div>
      </Notice>
    );
  }
  // Without a household there is no banner that would ask for the new sign-in.
  if (state.status === 'expired' && !app.vault.value) return <SignIn account={state.account} />;
  return (
    <SignedIn>
      <Steps
        key={memberId}
        manifestId={p.params['manifestId'] ?? ''}
        email={email}
        invitedAs={invitedAs}
      />
    </SignedIn>
  );
}
