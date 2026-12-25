import type { VNode } from 'preact';
import { useState } from 'preact/hooks';
import { invite, isPending } from '../../sharing/members.ts';
import type { Invited } from '../../sharing/members.ts';
import { emailOf, sameEmail } from '../../sharing/address.ts';
import { rosterOf } from '../../sharing/roster.ts';
import { t as tSharing } from '../../sharing/strings.ts';
import { Banner } from '../../ui/Banner.tsx';
import { Button, buttonClass } from '../../ui/Button.tsx';
import { Dialog } from '../../ui/Dialog.tsx';
import { FormDialog } from '../../ui/FormDialog.tsx';
import { Icon } from '../../ui/Icon.tsx';
import { TextInput } from '../../ui/TextInput.tsx';
import type { OpenVault } from '../../vault/open.ts';
import { AccessForm, hasProblem, NO_PROBLEMS, problemsWith } from './AccessForm.tsx';
import type { AccessValue } from './AccessForm.tsx';
import { CopyLink } from './CopyLink.tsx';
import { failureOf } from './failure.ts';
import { endOfDay } from './parts.ts';
import { t } from './strings.ts';
import styles from './members.module.css';

/** Addresses that have access, so another invitation would change it without saying so. */
const takenBy = (v: OpenVault) =>
  Object.entries(rosterOf(v)).flatMap(([id, { email, role }]) =>
    role === 'legacy' || isPending(id) ? [] : [email],
  );

export default function InviteDialog(p: {
  vault: OpenVault;
  email?: string;
  close: (result: null) => void;
}): VNode {
  const { vault: v } = p;
  // From before the invitation, which may get halfway and is then repeated.
  const [taken] = useState(() => takenBy(v));
  const [email, setEmail] = useState(p.email ?? '');
  const [access, setAccess] = useState<AccessValue>({
    role: 'full',
    scope: [],
    until: '',
    pageId: null,
  });
  const [isTried, setTried] = useState(false);
  const [failed, setFailed] = useState(t('inviteFailed'));
  const [invited, setInvited] = useState<Invited | null>(null);

  if (invited) {
    return <Sent invited={invited} email={email.trim()} onClose={() => p.close(null)} />;
  }

  const emailProblem =
    emailOf(email) === null
      ? tSharing('emailNeeded')
      : taken.some((other) => sameEmail(other, email))
        ? t('emailKnown')
        : null;
  const problems = problemsWith(v, access);
  const validate = () => {
    setTried(true);
    return emailProblem === null && !hasProblem(problems);
  };
  const submit = async () => {
    const { role, scope, until, pageId } = access;
    const expiresAt = until === '' ? null : endOfDay(until);
    try {
      setInvited(await invite(v, { email, role, scope, expiresAt, pageId }));
    } catch (error) {
      setFailed(failureOf(v, error, t('inviteFailed'), role).text);
      throw error;
    }
  };
  return (
    <FormDialog
      title={t('inviteTitle')}
      submit={t('send')}
      failed={failed}
      validate={validate}
      onSubmit={submit}
      onClose={() => p.close(null)}
    >
      <TextInput
        label={t('email')}
        help={t('emailHelp')}
        error={isTried ? emailProblem : null}
        required
        type="email"
        autocomplete="off"
        value={email}
        onChange={setEmail}
      />
      <AccessForm
        vault={v}
        value={access}
        problems={isTried ? problems : NO_PROBLEMS}
        onChange={setAccess}
      />
      <p class={styles.muted}>{t('mailNote')}</p>
    </FormDialog>
  );
}

function Sent(p: { invited: Invited; email: string; onClose: () => void }): VNode {
  const { emailFailed, joinUrl, manageUrl } = p.invited;
  const { email } = p;
  return (
    <Dialog
      title={manageUrl ? t('addTitle') : t(emailFailed ? 'sharedTitle' : 'sentTitle')}
      onClose={p.onClose}
      actions={
        <Button variant="primary" onClick={p.onClose}>
          {t('done')}
        </Button>
      }
    >
      <div class={styles.stack}>
        {manageUrl ? (
          <>
            <Banner tone="warn">{t('addWhy')}</Banner>
            <ol class={styles.facts}>
              <li>{t('add1')}</li>
              <li>{t('add2', { email })}</li>
              <li>{t('add3')}</li>
            </ol>
            <p>
              <a class={buttonClass()} href={manageUrl} target="_blank" rel="noreferrer">
                <Icon name="external" />
                {t('openDrive')}
              </a>
            </p>
          </>
        ) : emailFailed ? (
          <Banner tone="warn">{t('mailFailed', { email })}</Banner>
        ) : (
          <p>{t('sentText', { email })}</p>
        )}
        <CopyLink link={joinUrl} />
      </div>
    </Dialog>
  );
}
