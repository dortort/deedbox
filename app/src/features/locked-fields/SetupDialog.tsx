import type { VNode } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import { renderPdf } from '../../pdf/render.ts';
import { saveBlob } from '../../preview/download.ts';
import { printBlob } from '../../preview/print.ts';
import { attempt } from '../../shell/attempt.ts';
import { appAddress } from '../../summary/document/address.ts';
import { Banner } from '../../ui/Banner.tsx';
import { Button } from '../../ui/Button.tsx';
import { FormDialog } from '../../ui/FormDialog.tsx';
import { TextInput } from '../../ui/TextInput.tsx';
import { GROUPS, isGroup, newCode } from '../../vault/fieldLockCode.ts';
import { openKeys } from '../../vault/fieldLockKeys.ts';
import { locksOf } from '../../vault/fieldLockState.ts';
import { changeKey, turnOn } from '../../vault/fieldLockSetup.ts';
import type { OpenVault } from '../../vault/open.ts';
import { timestamp } from '../../vault/ops/record.ts';
import { isUsable, PassphraseFields } from './PassphraseFields.tsx';
import { problemOf } from './problems.ts';
import { SecretField } from './SecretField.tsx';
import { sheetDoc } from './sheet.ts';
import { t } from './strings.ts';
import { begin } from './work.ts';
import styles from './locked-fields.module.css';

type Step = 'about' | 'passphrase' | 'sheet' | 'check';
const BEFORE = { passphrase: 'about', sheet: 'passphrase', check: 'sheet' } as const;

const POINTS = [
  'whatDocuments',
  'whatVersions',
  'whatDownloads',
  'whatMembers',
  'whatLoss',
] as const;

/** Makes the first key, or one that takes the place of the key of now. */
export default function SetupDialog(p: {
  vault: OpenVault;
  isNewKey: boolean;
  close: (result: true | null) => void;
}): VNode {
  const { isNewKey, vault } = p;
  const [step, setStep] = useState<Step>('about');
  const [current, setCurrent] = useState('');
  const [value, setValue] = useState({ passphrase: '', again: '' });
  const [code, setCode] = useState<string | null>(null);
  const [isKept, setKept] = useState(false);
  const [group] = useState(() => Math.floor(Math.random() * GROUPS));
  const [typed, setTyped] = useState('');
  /** Whether somebody has tried to leave this step as it is. */
  const [isTried, setTried] = useState(false);
  const [problem, setProblem] = useState('');
  const [isBusy, setBusy] = useState<'print' | 'download' | null>(null);
  const leadRef = useRef<HTMLParagraphElement>(null);
  const seenRef = useRef<Step>(step);

  useEffect(() => {
    // What had the focus belongs to the step before.
    if (seenRef.current !== step) leadRef.current?.focus();
    seenRef.current = step;
  }, [step]);
  useEffect(() => {
    void newCode().then(setCode);
  }, []);

  const go = (next: Step) => {
    setTried(false);
    setStep(next);
  };
  const secret = { passphrase: current };

  const isReady = (): boolean => {
    setTried(true);
    switch (step) {
      case 'about':
        return !isNewKey || current !== '';
      case 'passphrase':
        return isUsable(value) && code !== null;
      case 'sheet':
        return isKept;
      case 'check':
        return isGroup(code ?? '', group, typed);
    }
  };

  const onward = async () => {
    if (step === 'about') {
      if (isNewKey) await checkCurrent();
      go('passphrase');
    } else if (step === 'passphrase') go('sheet');
    else if (step === 'sheet') go('check');
    else await finish();
  };

  /** Before anybody prints a sheet for nothing. */
  async function checkCurrent() {
    const config = locksOf(vault.model.vault.peek());
    try {
      if (config) await openKeys(config, secret);
    } catch (error) {
      setProblem(problemOf(error, secret, t('keyFailed')));
      throw error;
    }
  }

  async function finish() {
    const secrets = { passphrase: value.passphrase, code: code ?? '' };
    try {
      await begin(vault, (signal, onWritten) =>
        isNewKey
          ? changeKey(vault, secret, secrets, signal, onWritten)
          : turnOn(vault, secrets, signal, onWritten),
      );
    } catch (error) {
      setProblem(problemOf(error, secret, t(isNewKey ? 'keyFailed' : 'setUpFailed')));
      throw error;
    }
    p.close(true);
  }

  const sheet = (how: 'print' | 'download') =>
    attempt(async () => {
      setBusy(how);
      try {
        const household = vault.model.vault.peek()?.name.v ?? '';
        const app = appAddress('/');
        const madeAt = timestamp(vault);
        const { signal } = new AbortController();
        const pdf = await renderPdf(sheetDoc({ household, app, code: code ?? '', madeAt }), signal);
        if (how === 'print') await printBlob('pdf', pdf);
        else saveBlob(pdf, t('sheetFile'));
        setKept(true);
      } finally {
        setBusy(null);
      }
    }, t('sheetFailed'));

  return (
    <FormDialog
      title={t(isNewKey ? 'keyTitle' : 'setUpTitle')}
      submit={t(step !== 'check' ? 'continue' : isNewKey ? 'keyTitle' : 'turnOn')}
      failed={problem}
      validate={isReady}
      onSubmit={onward}
      onClose={() => p.close(null)}
      {...(step !== 'about' && {
        back: { label: t('back'), run: () => go(BEFORE[step]) },
      })}
    >
      {step === 'about' && (
        <>
          <p ref={leadRef} tabIndex={-1} class={styles.lead}>
            {t(isNewKey ? 'keyBody' : 'whatBody')}
          </p>
          {isNewKey ? (
            <SecretField
              kind="passphrase"
              label={t('current')}
              help={t('currentHelp')}
              value={current}
              error={isTried && current === '' ? t('passphraseWrong') : null}
              onChange={setCurrent}
            />
          ) : (
            <ul class={styles.points}>
              {POINTS.map((point) => (
                <li key={point}>{t(point)}</li>
              ))}
            </ul>
          )}
        </>
      )}
      {step === 'passphrase' && (
        <div class={styles.stack}>
          <p ref={leadRef} tabIndex={-1} class={styles.lead}>
            {t('passphraseLead')}
          </p>
          <PassphraseFields vault={vault} value={value} isTried={isTried} onChange={setValue} />
        </div>
      )}
      {step === 'sheet' && (
        <div class={styles.stack}>
          <p ref={leadRef} tabIndex={-1} class={styles.lead}>
            {t('sheetBody')}
          </p>
          <div class={styles.buttons}>
            <Button busy={isBusy === 'print'} onClick={() => void sheet('print')}>
              {t('print')}
            </Button>
            <Button
              icon="download"
              busy={isBusy === 'download'}
              onClick={() => void sheet('download')}
            >
              {t('download')}
            </Button>
          </div>
          {isTried && !isKept && <Banner tone="danger">{t('noSheet')}</Banner>}
        </div>
      )}
      {step === 'check' && (
        <div class={styles.stack}>
          <p ref={leadRef} tabIndex={-1} class={styles.lead}>
            {t('checkBody')}
          </p>
          <TextInput
            label={t('checkGroup', { n: group + 1 })}
            error={
              isTried && !isGroup(code ?? '', group, typed)
                ? t('checkWrong', { n: group + 1 })
                : null
            }
            required
            autocomplete="off"
            autocapitalize="characters"
            spellcheck={false}
            value={typed}
            onChange={setTyped}
          />
        </div>
      )}
    </FormDialog>
  );
}
