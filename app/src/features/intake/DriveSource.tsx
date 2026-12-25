import { MAX_FILE_BYTES } from '@deedbox/registry/validators.ts';
import type { VNode } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import type { SlotProps } from '../../feature.ts';
import { formatBytes } from '../../i18n/format.ts';
import { attempt, driveFull } from '../../shell/attempt.ts';
import { Link } from '../../shell/router.ts';
import { Button } from '../../ui/Button.tsx';
import { Icon } from '../../ui/Icon.tsx';
import type { IconName } from '../../ui/Icon.tsx';
import { IconButton } from '../../ui/IconButton.tsx';
import type { OpenVault } from '../../vault/open.ts';
import { clearFinished, copyAgain, imports, pickFromDrive } from './imports.ts';
import type { Import } from './imports.ts';
import { t } from './strings.ts';
import styles from './intake.module.css';

export default function DriveSource({ vault, dest }: SlotProps['add.source']): VNode {
  const [isBusy, setBusy] = useState(false);
  const area = useRef<HTMLDivElement>(null);
  useEffect(clearFinished, []);
  const choose = async () => {
    setBusy(true);
    await attempt(() => pickFromDrive(vault, dest));
    setBusy(false);
  };
  const shown = imports.value.filter(({ vaultId }) => vaultId === vault.id);
  return (
    <div class={styles.source} ref={area}>
      <p>{t('driveText')}</p>
      <Button
        icon="folder"
        busy={isBusy}
        disabled={!vault.editable.value}
        onClick={() => void choose()}
      >
        {t('chooseFromDrive')}
      </Button>
      <p role="status" class={styles.muted}>
        {resultOf(shown)}
      </p>
      {shown.length > 0 && (
        <ul class={styles.list}>
          {shown.map((row) => (
            <Row
              key={row.sourceId}
              vault={vault}
              row={row}
              onAgain={() => area.current?.querySelector('button')?.focus()}
            />
          ))}
        </ul>
      )}
    </div>
  );
}

function resultOf(rows: readonly Import[]): string {
  if (rows.some(({ status }) => status === 'copying')) return t('copying');
  const count = (...statuses: Import['status'][]) =>
    rows.filter(({ status }) => statuses.includes(status)).length;
  const parts = [
    ['driveKept', count('copied')],
    ['driveKnown', count('known')],
    ['driveLeft', count('refused', 'failed')],
  ] as const;
  return parts
    .filter(([, n]) => n > 0)
    .map(([key, n]) => t(key, { n }))
    .join(' ');
}

const ICONS: Record<Import['status'], IconName> = {
  copying: 'file',
  copied: 'check',
  known: 'info',
  refused: 'warning',
  failed: 'warning',
};

function said({ status, refusal, problem }: Import): string {
  switch (status) {
    case 'copying':
      return t('copying');
    case 'copied':
      return t('copied');
    case 'known':
      return t('alreadyThere');
    case 'refused':
      return refusal === 'size'
        ? t('refusedSize', { size: formatBytes(MAX_FILE_BYTES) })
        : t('refusedType');
    case 'failed':
      if (problem === 'offline') return t('failedOffline');
      if (problem === 'quota') return driveFull();
      return problem === 'no-access' || problem === 'policy'
        ? t('failedNoAccess')
        : t('failedCopy');
  }
}

function Row(p: { vault: OpenVault; row: Import; onAgain: () => void }): VNode {
  const { vault, row, onAgain } = p;
  const { status, fileId } = row;
  const name = row.name ?? t('unknownFile');
  // The button goes while the file is copied, and the focus must not go with it.
  const again = () => {
    onAgain();
    void copyAgain(vault, row);
  };
  return (
    <li class={`${styles.file} ${styles[status] ?? ''}`}>
      <Icon name={ICONS[status]} />
      <div class={styles.what}>
        {fileId === null ? <span>{name}</span> : <Link href={`/f/${fileId}`}>{name}</Link>}
        <span class={styles.muted}>{said(row)}</span>
      </div>
      {status === 'failed' && (
        <IconButton icon="refresh" label={t('tryAgain', { name })} onClick={again} />
      )}
      {status === 'known' && (
        <IconButton icon="copy" label={t('copyAgain', { name })} onClick={again} />
      )}
    </li>
  );
}
