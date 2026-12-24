import type { VNode } from 'preact';
import { useState } from 'preact/hooks';
import { useApp } from '../app.ts';
import type { VaultRef } from '../vault/open.ts';
import { Banner } from '../ui/Banner.tsx';
import { Button } from '../ui/Button.tsx';
import { TextInput } from '../ui/TextInput.tsx';
import { useHouseholds } from './households.ts';
import { launch } from './launch.ts';
import { navigate } from './router.ts';
import { ScreenMark } from './Screen.tsx';
import { t } from './strings.ts';
import styles from './createHousehold.module.css';

/** `vaults` are the ones this person has already. */
export function CreateHousehold(p: { vaults: readonly VaultRef[] }): VNode {
  const households = useHouseholds();
  const state = useApp().auth.state.value;
  const [name, setName] = useState(() => {
    const family =
      state.status === 'signed-out' ? '' : state.account.name.trim().split(/\s+/).at(-1);
    return family ? t('defaultName', { name: family }) : '';
  });
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<'name' | 'failed' | null>(null);

  const submit = async (event: SubmitEvent) => {
    event.preventDefault();
    if (!name.trim()) {
      setProblem('name');
      return;
    }
    setProblem(null);
    setBusy(true);
    try {
      await households.create(name.trim());
      navigate('/', { replace: true });
    } catch (error) {
      console.warn(error);
      setProblem('failed');
      setBusy(false);
    }
  };

  return (
    <>
      <h1>{t('createTitle')}</h1>
      <form class={styles.form} noValidate onSubmit={(event) => void submit(event)}>
        <TextInput
          label={t('householdName')}
          help={launch.value?.action === 'create' ? t('createHelpFolder') : t('createHelp')}
          error={problem === 'name' ? t('householdNameNeeded') : null}
          required
          autocomplete="off"
          maxLength={100}
          readOnly={busy}
          value={name}
          onChange={setName}
        />
        {problem === 'failed' && <Banner tone="danger">{t('createFailed')}</Banner>}
        <div class={styles.buttons}>
          <Button type="submit" variant="primary" busy={busy}>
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
      {p.vaults.length === 0 && <p class={styles.invited}>{t('invited')}</p>}
      <ScreenMark id="create" title={t('createTitle')} />
    </>
  );
}
