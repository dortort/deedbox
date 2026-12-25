import type { VNode } from 'preact';
import { useEffect, useState } from 'preact/hooks';
import type { SlotProps } from '../../feature.ts';
import type { About } from '../../google/drive.ts';
import { renameHousehold } from '../../household/rename.ts';
import { formatBytes } from '../../i18n/format.ts';
import { householdName } from '../../shell/households.ts';
import { toast } from '../../shell/toasts.tsx';
import { Button } from '../../ui/Button.tsx';
import { TextInput } from '../../ui/TextInput.tsx';
import { useUnsaved } from '../../ui/useUnsaved.ts';
import type { OpenVault } from '../../vault/open.ts';
import { t } from './strings.ts';
import styles from './Settings.module.css';

function Name(p: { vault: OpenVault }): VNode {
  const { vault } = p;
  const current = householdName(vault);
  const [name, setName] = useState(current);
  const [problem, setProblem] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  useEffect(() => setName(current), [current]);
  useUnsaved(name !== current);
  if (vault.role === 'partial') return <p class={styles.name}>{current}</p>;

  const isEditable = vault.editable.value;
  const save = async () => {
    if (!name.trim()) {
      setProblem(t('householdNameNeeded'));
      return;
    }
    setProblem(null);
    setSaving(true);
    try {
      await renameHousehold(vault, name);
      toast(t('renamed'));
    } catch (error) {
      console.warn(error);
      setProblem(t('renameFailed'));
    } finally {
      setSaving(false);
    }
  };
  return (
    <form
      class={styles.nameForm}
      onSubmit={(event) => {
        event.preventDefault();
        if (!saving) void save();
      }}
    >
      <TextInput
        label={t('householdName')}
        value={name}
        onChange={setName}
        error={problem}
        required
        disabled={!isEditable}
        autocomplete="off"
        {...(!isEditable && { help: t('offlineHelp') })}
      />
      <Button type="submit" busy={saving} disabled={!isEditable}>
        {t('save')}
      </Button>
    </form>
  );
}

function Storage(p: { vault: OpenVault }): VNode {
  const { app, driveId, model } = p.vault;
  const [quota, setQuota] = useState<About['storageQuota'] | null>(null);
  useEffect(() => {
    let current = true;
    // What a shared drive holds does not count towards anybody's own storage.
    if (driveId === null) {
      app.drive.about().then(
        ({ storageQuota }) => current && setQuota(storageQuota),
        () => {},
      );
    }
    return () => {
      current = false;
    };
  }, [app, driveId]);
  const files = [...model.files.value.values()];
  const size = files.reduce((sum, { item }) => sum + Number(item.size ?? 0), 0);
  return (
    <div class={styles.lines}>
      <h3>{t('storage')}</h3>
      <p>{t('storageHousehold', { n: files.length, size: formatBytes(size) })}</p>
      {quota?.limit !== undefined && (
        <p class={styles.muted}>
          {t('storageAccount', {
            used: formatBytes(Number(quota.usage)),
            limit: formatBytes(Number(quota.limit)),
          })}
        </p>
      )}
    </div>
  );
}

export default function HouseholdSection(p: SlotProps['settings.section']): VNode | null {
  const { vault } = p;
  if (!vault) return null;
  const folder = vault.model.item(vault.id)?.webViewLink;
  return (
    <div class={styles.section}>
      <Name vault={vault} />
      <Storage vault={vault} />
      {folder && (
        <p>
          <a href={folder} target="_blank" rel="noreferrer">
            {t('folder')}
          </a>
        </p>
      )}
    </div>
  );
}
