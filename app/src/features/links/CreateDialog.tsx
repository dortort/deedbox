import type { VNode } from 'preact';
import { useRef, useState } from 'preact/hooks';
import { MAX_LOCKED_BYTES } from '../../core/dbx.ts';
import { GoogleError } from '../../google/http.ts';
import { formatBytes } from '../../i18n/format.ts';
import {
  canLock,
  createLink,
  DURATIONS,
  endLink,
  LinkRefused,
  needsPassphrase,
} from '../../sharing/links.ts';
import type { Duration, LinkStep, MadeLink } from '../../sharing/links.ts';
import { explainRefusal } from '../../sharing/permissions.ts';
import { attempt, explain } from '../../shell/attempt.ts';
import { Banner } from '../../ui/Banner.tsx';
import { Checkbox } from '../../ui/Checkbox.tsx';
import { FormDialog } from '../../ui/FormDialog.tsx';
import { Progress } from '../../ui/Progress.tsx';
import { Select } from '../../ui/Select.tsx';
import { TextInput } from '../../ui/TextInput.tsx';
import type { VaultFile } from '../../vault/model.ts';
import type { OpenVault } from '../../vault/open.ts';
import { Ready } from './Ready.tsx';
import { t } from './strings.ts';
import { invitation } from './texts.ts';
import styles from './links.module.css';

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const LASTS = Object.keys(DURATIONS) as Duration[];
const STEPS = {
  copy: 'stepCopy',
  lock: 'stepLock',
  upload: 'stepUpload',
  share: 'stepShare',
} as const satisfies Record<LinkStep, string>;

/** Why there is no link, in words. */
function problemOf(error: unknown, email: string | null): string {
  if (error instanceof LinkRefused) {
    if (error.problem === 'has-access') return t('hasAccess', { email: email ?? '' });
    if (error.problem === 'needs-passphrase') return t('lockedForced');
    return t('cannotLock', { size: formatBytes(MAX_LOCKED_BYTES) });
  }
  const refusal = explainRefusal(error);
  const isPolicy =
    error instanceof GoogleError &&
    (error.reason === 'invalidSharingRequest' || error.kind === 'policy');
  if (isPolicy && email === null) return t('refusedPublic');
  return refusal ?? explain(error, t('allFailed'));
}

export default function CreateDialog(p: {
  vault: OpenVault;
  file: VaultFile;
  close: (result: null) => void;
}): VNode {
  const { file, vault } = p;
  const mustLock = needsPassphrase(vault, file);
  const isLockable = canLock(file);
  const [isPublic, setPublic] = useState(false);
  const [email, setEmail] = useState('');
  const [emailError, setEmailError] = useState<string | null>(null);
  const [lasts, setLasts] = useState<Duration>('week');
  const [locked, setLocked] = useState(mustLock);
  const [step, setStep] = useState<{ step: LinkStep; fraction: number | undefined } | null>(null);
  const [problem, setProblem] = useState('');
  const [made, setMade] = useState<MadeLink | null>(null);
  const closedRef = useRef(false);

  if (made) return <Ready made={made} onClose={() => p.close(null)} />;

  const validate = () => {
    const isMissing = !isPublic && !EMAIL.test(email.trim());
    setEmailError(isMissing ? t('emailMissing') : null);
    return !isMissing;
  };

  async function submit() {
    const recipient = isPublic ? null : email.trim();
    const told = { recipient, passphrase: locked };
    const wanted = {
      fileId: file.id,
      recipient,
      lasts,
      locked,
      message: (expiresAt: string) => invitation({ ...told, expiresAt }),
    };
    try {
      const link = await createLink(vault, wanted, (now, fraction) =>
        setStep({ step: now, fraction }),
      );
      // Its passphrase would never be seen.
      if (closedRef.current) await attempt(() => endLink(vault, link.id), t('endFailed'));
      else setMade(link);
    } catch (error) {
      setProblem(problemOf(error, recipient));
      throw error;
    } finally {
      setStep(null);
    }
  }

  const who = (toAnyone: boolean, label: string, help: string) => (
    <label class={styles.option}>
      <input
        type="radio"
        name="who"
        checked={isPublic === toAnyone}
        onChange={() => setPublic(toAnyone)}
      />
      <strong>{label}</strong>
      <span class={styles.muted}>{help}</span>
    </label>
  );

  return (
    <FormDialog
      title={t('action')}
      submit={t('submit')}
      failed={problem}
      validate={validate}
      onSubmit={submit}
      onClose={() => {
        closedRef.current = true;
        p.close(null);
      }}
    >
      <p class={styles.name}>{file.item.name}</p>
      {step ? (
        <Progress
          label={t(STEPS[step.step])}
          {...(step.fraction !== undefined && { value: step.fraction })}
        />
      ) : (
        <>
          <fieldset class={styles.options}>
            <legend>{t('who')}</legend>
            {who(false, t('onePerson'), t('onePersonHelp'))}
            {who(true, t('anyone'), t('anyoneHelp'))}
          </fieldset>
          {!isPublic && (
            <TextInput
              type="email"
              label={t('email')}
              help={t('emailHelp')}
              error={emailError}
              required
              autocomplete="off"
              value={email}
              onChange={setEmail}
            />
          )}
          <Select
            label={t('lasts')}
            help={t('untilHelp')}
            required
            value={lasts}
            options={LASTS.map((value) => ({ value, label: t(value) }))}
            onChange={(value) => setLasts(value as Duration)}
          />
          <Checkbox
            label={t('lockedLabel')}
            help={
              !isLockable
                ? t('cannotLock', { size: formatBytes(MAX_LOCKED_BYTES) })
                : t(mustLock ? 'lockedForced' : 'lockedHelp')
            }
            checked={locked}
            disabled={mustLock || !isLockable}
            onChange={setLocked}
          />
          {mustLock && !isLockable && <Banner tone="warn">{t('lockedForced')}</Banner>}
        </>
      )}
    </FormDialog>
  );
}
