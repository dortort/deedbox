import type { VNode } from 'preact';
import { useState } from 'preact/hooks';
import {
  CalendarStays,
  deleteHousehold,
  linksOutOfReach,
  ownedByOthers,
  peopleIn,
} from '../../household/delete.ts';
import type { DeleteStep } from '../../household/delete.ts';
import { allowCalendar } from '../../reminders/calendar.ts';
import { openLinks } from '../../sharing/links.ts';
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
  links: () => t('stepLinks'),
  people: () => t('stepPeople'),
  calendar: () => t('stepCalendar'),
  trash: () => t('stepTrash'),
  forget: () => t('stepForget'),
};

const SHOWN = 5;

/** What the dialog says about others. It stays as it was while they lose access. */
function othersOf(vault: OpenVault) {
  const people = peopleIn(vault).map(([, member]) => member);
  return {
    haveAccess: people.length + openLinks(vault).length > 0,
    mayHaveCalendar: vault.app.config.calendar && people.some(({ role }) => role === 'full'),
    owned: ownedByOthers(vault),
    links: linksOutOfReach(vault).length,
  };
}

/** Spaces and case are no sign of a mistake. */
const plain = (text: string) => text.trim().replaceAll(/\s+/g, ' ').toLocaleLowerCase();

export default function DeleteDialog(p: {
  vault: OpenVault;
  households: Households;
  hasCalendar: boolean;
  close: (result: null) => void;
}): VNode {
  const { vault, households, hasCalendar, close } = p;
  const [name] = useState(() => householdName(vault));
  const [others] = useState(() => othersOf(vault));
  const [typed, setTyped] = useState('');
  const [step, setStep] = useState<DeleteStep | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const isMatch = plain(typed) === plain(name);

  const run = async () => {
    setProblem(null);
    try {
      if (hasCalendar) {
        setStep('calendar');
        // First, straight from the click, because it may open Google's window.
        if (!(await allowCalendar(vault.app))) throw new CalendarStays();
      }
      await deleteHousehold(vault, setStep);
    } catch (error) {
      console.warn(error);
      setStep(null);
      setProblem(t(error instanceof CalendarStays ? 'deleteCalendarFailed' : 'deleteFailed'));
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
        {others.haveAccess && <li>{t('deleteAccess')}</li>}
        {hasCalendar && <li>{t('deleteCalendar')}</li>}
        {others.mayHaveCalendar && <li>{t('deleteCalendars')}</li>}
        {others.links > 0 && <li>{t('deleteLinks', { n: others.links })}</li>}
        <li>
          {t('deleteOthers')}
          {others.owned.length > 0 && (
            <ul>
              {others.owned.slice(0, SHOWN).map((one) => (
                <li key={one.id}>{t('deleteOwned', { name: one.name, owner: one.owner })}</li>
              ))}
              {others.owned.length > SHOWN && (
                <li>{t('deleteOwnedMore', { n: others.owned.length - SHOWN })}</li>
              )}
            </ul>
          )}
        </li>
        <li>{t('deleteStays')}</li>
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
            error={problem}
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
