import type { VNode } from 'preact';
import { useState } from 'preact/hooks';
import { invite, isPending, sameEmail } from '../../sharing/members.ts';
import type { Invited } from '../../sharing/members.ts';
import { rosterOf } from '../../sharing/roster.ts';
import { Banner } from '../../ui/Banner.tsx';
import { Button, buttonClass } from '../../ui/Button.tsx';
import { Dialog } from '../../ui/Dialog.tsx';
import { FormDialog } from '../../ui/FormDialog.tsx';
import { Icon } from '../../ui/Icon.tsx';
import { TextInput } from '../../ui/TextInput.tsx';
import type { OpenVault } from '../../vault/open.ts';
import { AccessForm, NO_PROBLEMS, problemsWith } from './AccessForm.tsx';
import type { AccessValue } from './AccessForm.tsx';
import { CopyLink } from './CopyLink.tsx';
import { failureOf } from './failure.ts';
import { endOfDay } from './parts.ts';
import { t } from './strings.ts';
import styles from './members.module.css';

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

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
  const [emailProblem, setEmailProblem] = useState<string | null>(null);
  const [access, setAccess] = useState<AccessValue>({
    role: 'full',
    scope: [],
    until: '',
    pageId: null,
  });
  const [problems, setProblems] = useState(NO_PROBLEMS);
  const [failed, setFailed] = useState(t('inviteFailed'));
  const [invited, setInvited] = useState<Invited | null>(null);

  if (invited) {
    return <Sent invited={invited} email={email.trim()} onClose={() => p.close(null)} />;
  }

  const validate = () => {
    const address = email.trim();
    const wrong = !EMAIL.test(address)
      ? t('emailNeeded')
      : taken.some((other) => sameEmail(other, address))
        ? t('emailKnown')
        : null;
    const found = problemsWith(v, access);
    setEmailProblem(wrong);
    setProblems(found);
    return wrong === null && found.scope === null && found.until === null;
  };
  const submit = async () => {
    const { role, scope, until, pageId } = access;
    const expiresAt = until === '' ? null : endOfDay(until);
    try {
      setInvited(await invite(v, { email, role, scope, expiresAt, pageId }));
    } catch (error) {
      setFailed(failureOf(error, t('inviteFailed')).text);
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
        error={emailProblem}
        required
        type="email"
        autocomplete="off"
        value={email}
        onChange={setEmail}
      />
      <AccessForm vault={v} value={access} problems={problems} onChange={setAccess} />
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
