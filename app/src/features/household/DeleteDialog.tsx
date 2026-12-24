import type { VNode } from 'preact';
import { useState } from 'preact/hooks';
import { deleteHousehold } from '../../household/delete.ts';
import type { DeleteStep } from '../../household/delete.ts';
import { householdName } from '../../shell/households.ts';
import type { Households } from '../../shell/households.ts';
import { navigate } from '../../shell/router.ts';
import { toast } from '../../shell/toasts.tsx';
import { Button } from '../../ui/Button.tsx';
import { Dialog } from '../../ui/Dialog.tsx';
import { Progress } from '../../ui/Progress.tsx';
import { TextInput } from '../../ui/TextInput.tsx';
import type { OpenVault } from '../../vault/open.ts';
import { t } from './strings.ts';
import styles from './household.module.css';

const STEPS: Record<DeleteStep, () => string> = {
  trash: () => t('stepTrash'),
  forget: () => t('stepForget'),
};

/** Spaces and case are no sign of a mistake. */
const plain = (text: string) => text.trim().replaceAll(/\s+/g, ' ').toLocaleLowerCase();

export default function DeleteDialog(p: {
  vault: OpenVault;
  households: Households;
  close: (result: null) => void;
}): VNode {
  const { vault, households, close } = p;
  const [name] = useState(() => householdName(vault));
  const [typed, setTyped] = useState('');
  const [step, setStep] = useState<DeleteStep | null>(null);
  const [failed, setFailed] = useState(false);
  const isMatch = plain(typed) === plain(name);

  const run = async () => {
    setFailed(false);
    try {
      await deleteHousehold(vault, setStep);
    } catch (error) {
      console.warn(error);
      setStep(null);
      setFailed(true);
      // This dialog has gone with its household by then.
      if (vault.app.vault.peek() !== vault) toast(t('forgetFailed'));
      return;
    }
    navigate('/', { replace: true });
    toast(t('deleted'));
    await households.choose();
  };
  return (
    <Dialog
      title={t('deleteTitle', { name })}
      onClose={() => {
        if (step === null) close(null);
      }}
      actions={
        step === null && (
          <>
            <Button onClick={() => close(null)}>{t('cancel')}</Button>
            <Button type="submit" form="delete-household" variant="danger" disabled={!isMatch}>
              {t('delete')}
            </Button>
          </>
        )
      }
    >
      <ul class={styles.facts}>
        <li>{t('deleteTrash')}</li>
        <li>{t('deleteOthers')}</li>
        <li>{t('deleteStays')}</li>
        {vault.app.config.calendar && <li>{t('deleteCalendars')}</li>}
      </ul>
      {step === null ? (
        <form
          id="delete-household"
          onSubmit={(event) => {
            event.preventDefault();
            if (isMatch) void run();
          }}
        >
          <TextInput
            label={t('typeName', { name })}
            value={typed}
            onChange={setTyped}
            error={failed ? t('deleteFailed') : null}
            autocomplete="off"
            autofocus
          />
        </form>
      ) : (
        <Progress label={STEPS[step]()} />
      )}
    </Dialog>
  );
}
