import type { VNode } from 'preact';
import { useCallback, useEffect, useRef, useState } from 'preact/hooks';
import { useApp } from '../app.ts';
import type { VaultRef } from '../vault/open.ts';
import { GoogleError } from '../google/http.ts';
import { canMakeDrives, isRefusal, lookAtFolder, membersOf } from '../vault/sharedDrive.ts';
import { Button } from '../ui/Button.tsx';
import { TextInput } from '../ui/TextInput.tsx';
import { explain } from './attempt.ts';
import {
  Access,
  asksFor,
  DriveSteps,
  KeepWhere,
  Looking,
  Problem,
  problemWith,
} from './createHouseholdPlace.tsx';
import type { Agreed, Chosen } from './createHouseholdPlace.tsx';
import { useHouseholds } from './households.ts';
import { launch } from './launch.ts';
import { navigate } from './router.ts';
import { ScreenMark } from './Screen.tsx';
import { t } from './strings.ts';
import styles from './createHousehold.module.css';

const NOBODY: Agreed = { access: false, only: false };

function explainRefusal(error: unknown, inDrive: boolean): string {
  if (inDrive && error instanceof GoogleError && error.kind === 'quota')
    return t('sharedDriveFull');
  if (inDrive && isRefusal(error)) return t('sharedDriveRefused');
  return explain(error, t('createFailed'));
}

/** `vaults` are the ones this person has already. */
export function CreateHousehold(p: { vaults: readonly VaultRef[] }): VNode {
  const households = useHouseholds();
  const app = useApp();
  const state = app.auth.state.value;
  const launched = launch.value?.action === 'create' ? launch.value.folderId : null;
  const [name, setName] = useState(() => {
    const family =
      state.status === 'signed-out' ? '' : state.account.name.trim().split(/\s+/).at(-1);
    const suggested = family ? t('defaultName', { name: family }) : '';
    return p.vaults.some((vault) => vault.name === suggested) ? '' : suggested;
  });
  const [canMake, setCanMake] = useState(false);
  const [wantsDrive, setWantsDrive] = useState(false);
  const [chosen, setChosen] = useState<Chosen>({ state: 'none' });
  const [isPicking, setIsPicking] = useState(false);
  const [agreed, setAgreed] = useState(NOBODY);
  const [busy, setBusy] = useState(false);
  const [isNameless, setIsNameless] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const lookRef = useRef(0);

  const showFailure = useCallback((error: unknown) => {
    console.warn(error);
    setChosen({ state: 'failed', message: explain(error, t('folderFailed')) });
  }, []);
  const look = useCallback(
    async (folderId: string) => {
      lookRef.current += 1;
      const mine = lookRef.current;
      setProblem(null);
      setAgreed(NOBODY);
      setChosen({ state: 'looking' });
      try {
        const place = await lookAtFolder(app, folderId);
        if (mine === lookRef.current) setChosen({ state: 'found', place });
      } catch (error) {
        if (mine === lookRef.current) showFailure(error);
      }
    },
    [app, showFailure],
  );
  const pick = async () => {
    setIsPicking(true);
    try {
      const [folderId] = await app.picker.pick({ kind: 'folder', sharedDrives: true });
      if (folderId !== undefined) await look(folderId);
    } catch (error) {
      showFailure(error);
    } finally {
      setIsPicking(false);
    }
  };

  useEffect(() => {
    if (launched !== null) {
      void look(launched);
      return;
    }
    app.drive.about().then(
      (about) => setCanMake(canMakeDrives(about)),
      (error: unknown) => console.warn(error),
    );
  }, [launched, app, look]);

  const usesFolder = launched !== null || wantsDrive;
  const isLooking = usesFolder && chosen.state === 'looking';
  const failure = usesFolder && chosen.state === 'failed' ? chosen.message : null;
  const place = usesFolder && chosen.state === 'found' ? chosen.place : null;
  const unfit = place && problemWith(place, wantsDrive);
  const inDrive = wantsDrive || (place !== null && place.driveId !== null);
  const usable = unfit === null ? place : null;
  const asks = usable ? asksFor(usable) : NOBODY;

  const missing = (): string | null => {
    if (!usesFolder) return null;
    if (!place) return t('folderNeeded');
    if (unfit) return unfit;
    const isAgreed = (!asks.access || agreed.access) && (!asks.only || agreed.only);
    return isAgreed ? null : t('agreeNeeded');
  };

  const submit = async (event: SubmitEvent) => {
    event.preventDefault();
    if (busy || failure !== null) return;
    const wanted = name.trim();
    setIsNameless(!wanted);
    const reason = missing();
    setProblem(reason);
    if (!wanted || reason !== null) return;
    setBusy(true);
    try {
      if (usable) {
        const members = membersOf(usable.others ?? [], app.clock.now());
        const hasMembers = Object.keys(members).length > 0;
        await households.create(wanted, { parentId: usable.id, ...(hasMembers && { members }) });
      } else await households.create(wanted);
      navigate('/', { replace: true });
    } catch (error) {
      console.warn(error);
      setProblem(explainRefusal(error, inDrive));
      setBusy(false);
    }
  };

  const choose = (next: boolean) => {
    setProblem(null);
    setWantsDrive(next);
  };
  const help = wantsDrive
    ? t('createHelpDrive')
    : launched === null
      ? t('createHelp')
      : t('createHelpFolder');

  return (
    <>
      <h1>{t('createTitle')}</h1>
      <form class={styles.form} noValidate onSubmit={(event) => void submit(event)}>
        <TextInput
          label={t('householdName')}
          help={help}
          error={isNameless ? t('householdNameNeeded') : null}
          required
          autocomplete="off"
          maxLength={100}
          readOnly={busy}
          value={name}
          onChange={setName}
        />
        {launched === null &&
          (canMake ? (
            <KeepWhere inDrive={wantsDrive} disabled={busy} onChange={choose} />
          ) : (
            <div>
              <Button
                variant="quiet"
                icon={wantsDrive ? 'home' : 'people'}
                disabled={busy}
                onClick={() => choose(!wantsDrive)}
              >
                {wantsDrive ? t('useMine') : t('useOthersDrive')}
              </Button>
            </div>
          ))}
        {wantsDrive && (
          <DriveSteps
            canMake={canMake}
            place={chosen.state === 'found' ? chosen.place : null}
            busy={isPicking}
            disabled={busy}
            onPick={() => void pick()}
          />
        )}
        {isLooking && <Looking />}
        {failure !== null && (
          <Problem
            action={
              launched !== null && (
                <Button onClick={() => void look(launched)}>{t('tryAgain')}</Button>
              )
            }
          >
            {failure}
          </Problem>
        )}
        {unfit && problem === null && <Problem>{unfit}</Problem>}
        {usable && (asks.access || asks.only) && (
          <Access place={usable} agreed={agreed} disabled={busy} onAgree={setAgreed} />
        )}
        {problem !== null && <Problem>{problem}</Problem>}
        <div class={styles.buttons}>
          <Button type="submit" variant="primary" busy={busy || isLooking}>
            {t('create')}
          </Button>
          {p.vaults.length > 0 && !busy && (
            <Button
              variant="quiet"
              onClick={() => {
                launch.value = null;
                void households.choose();
              }}
            >
              {t('back')}
            </Button>
          )}
        </div>
        {busy && (
          <p role="status" class={styles.progress}>
            {t('creating')}
          </p>
        )}
      </form>
      {p.vaults.length === 0 && <p class={styles.muted}>{t('invited')}</p>}
      <ScreenMark id="create" title={t('createTitle')} />
    </>
  );
}
