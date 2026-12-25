import type { VNode } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import type { Account } from '../../google/auth.ts';
import type { AppLock } from '../../lock/appLock.ts';
import type { Passkey } from '../../lock/passkeys.ts';
import { t } from '../../lock/strings.ts';
import { FormDialog } from '../../ui/FormDialog.tsx';
import styles from './AppLockPanel.module.css';

type Step = 'create' | 'check' | 'screen';

/** Whether the browser can encrypt with a passkey shows only once one is there and has been used. */
export default function TurnOnDialog(p: {
  lock: AppLock;
  account: Account;
  close: (done: true | null) => void;
}): VNode {
  const { lock, close } = p;
  const [step, setStep] = useState<Step>('create');
  const [passkey, setPasskey] = useState<Passkey | null>(null);
  const closedRef = useRef(false);
  const textRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    // The text has changed under the button that has the focus.
    if (step === 'screen') textRef.current?.focus();
  }, [step]);

  const submit = async () => {
    const made = passkey ?? (await lock.passkeys.create(p.account));
    setPasskey(made);
    if (step !== 'screen') {
      setStep('check');
      const secret = await lock.passkeys.ask(made);
      if (closedRef.current) return;
      if (!secret) {
        setStep('screen');
        return;
      }
      await lock.turnOn(made, secret);
    } else {
      await lock.turnOn(made, null);
    }
    close(true);
  };

  const texts = {
    create: ['turnOn', 'create', 'createFailed'],
    check: ['turnOn', 'check', 'checkFailed'],
    screen: ['screenTitle', 'screenUse', 'checkFailed'],
  } as const;
  const [title, button, failed] = texts[step];
  return (
    <FormDialog
      title={t(title)}
      size="small"
      submit={t(button)}
      failed={t(failed)}
      onSubmit={submit}
      onClose={() => {
        closedRef.current = true;
        close(null);
      }}
    >
      <div ref={textRef} class={styles.text} tabIndex={-1}>
        {step === 'create' && (
          <>
            <p>{t('createIntro')}</p>
            <p>{t('createWhere')}</p>
          </>
        )}
        {step === 'check' && <p>{t('checkIntro')}</p>}
        {step === 'screen' && (
          <>
            <p>{t('screenIntro')}</p>
            <p>{t('screenWarning')}</p>
          </>
        )}
      </div>
    </FormDialog>
  );
}
