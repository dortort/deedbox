import type { VNode } from 'preact';
import { useCallback, useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { useApp } from '../../app.ts';
import { formatBytes } from '../../i18n/format.ts';
import { attempt } from '../../shell/attempt.ts';
import { householdName } from '../../shell/households.ts';
import { Link } from '../../shell/router.ts';
import { queue } from '../../uploads/queue.ts';
import { Button } from '../../ui/Button.tsx';
import { Card } from '../../ui/Card.tsx';
import { Combobox } from '../../ui/Combobox.tsx';
import { EmptyState } from '../../ui/EmptyState.tsx';
import { Icon } from '../../ui/Icon.tsx';
import { Spinner } from '../../ui/Spinner.tsx';
import type { OpenVault } from '../../vault/open.ts';
import type { FileDest } from '../../vault/ops/files.ts';
import { openPages } from '../../vault/rights.ts';
import { connect } from './client.ts';
import { look, phase, rows, take } from './intake.ts';
import type { Row } from './intake.ts';
import { isOffered } from './store.ts';
import { StoreLink } from './StoreLink.tsx';
import { t } from './strings.ts';
import styles from './intake.module.css';

function said({ status, upload }: Row): string {
  if (status !== 'uploading') return t(status);
  const isFailed = queue.value.find(({ key }) => key === upload)?.status === 'failed';
  return isFailed ? t('uploadFailed') : t('uploading');
}

function Item(p: { row: Row }): VNode {
  const { row } = p;
  const { name, size, status, part, fileId } = row;
  const isIn = status === 'done' || status === 'known';
  const isProblem = status === 'failed' || status === 'refused';
  return (
    <li class={isIn ? styles.done : isProblem ? styles.problem : undefined}>
      <Icon name={isIn ? 'check' : isProblem ? 'warning' : 'file'} />
      <div>
        {fileId === null ? <span>{name}</span> : <Link href={`/f/${fileId}`}>{name}</Link>}
        <span class={styles.muted}>
          {formatBytes(size)} · {said(row)}
        </span>
        {status === 'fetching' && <progress aria-label={name} value={part} max={1} />}
      </div>
    </li>
  );
}

function RecordChoice(p: { vault: OpenVault; onChoose: (pageId: string) => void }): VNode {
  const pages = openPages(p.vault);
  if (pages.length === 0) {
    return (
      <EmptyState icon="lock">
        <p>{t('cannotAdd')}</p>
      </EmptyState>
    );
  }
  return (
    <Card>
      <p>{t('chooseRecordWhy')}</p>
      <Combobox
        label={t('chooseRecord')}
        value={null}
        options={pages.map(({ id, title }) => ({ value: id, label: title }))}
        onChange={(pageId) => pageId && p.onChoose(pageId)}
      />
    </Card>
  );
}

function Missing(): VNode {
  return (
    <EmptyState icon="warning" title={t('missing')} {...(isOffered() && { action: <StoreLink /> })}>
      <p>{t('missingWhy')}</p>
    </EmptyState>
  );
}

function Items(p: { vault: OpenVault; dest: FileDest | null }): VNode {
  const { vault, dest } = p;
  const items = rows.value;
  if (items.length === 0) {
    return (
      <EmptyState icon="inbox" title={t('nothing')}>
        <p>{t('nothingWhy')}</p>
      </EmptyState>
    );
  }
  const added = items.filter(({ fileId }) => fileId !== null).length;
  const isExpired = vault.app.auth.state.value.status === 'expired';
  return (
    <Card>
      {!vault.editable.value ? (
        <p>{t('offline')}</p>
      ) : (
        isExpired && added < items.length && <p>{t('signIn')}</p>
      )}
      <ul class={styles.items}>
        {items.map((row) => (
          <Item key={row.id} row={row} />
        ))}
      </ul>
      <p role="status">{t('arrived', { n: added, total: items.length })}</p>
      {added > 0 && dest && (
        <p>
          <Link href={dest.to === 'inbox' ? '/inbox' : `/p/${dest.pageId}`}>
            {t(dest.to === 'inbox' ? 'goInbox' : 'goRecord')}
          </Link>
        </p>
      )}
    </Card>
  );
}

function Screen(p: { vault: OpenVault }): VNode {
  const { vault } = p;
  const { extensionId } = vault.app.config;
  const extension = useMemo(() => connect(extensionId), [extensionId]);
  // A partial member has no Inbox.
  const [pageId, setPageId] = useState<string | null>(null);
  const isPartial = vault.role === 'partial';
  const dest = useMemo<FileDest | null>(() => {
    if (!isPartial) return { to: 'inbox' };
    return pageId === null ? null : { to: 'page', pageId };
  }, [isPartial, pageId]);

  const bring = useCallback(
    (retry: boolean) =>
      attempt(async () => {
        await look(extension);
        if (dest) await take(vault, dest, extension, { retry });
      }),
    [vault, dest, extension],
  );
  const isEditable = vault.editable.value;
  useEffect(() => {
    void bring(false);
    // Somebody who captured more comes back to this tab.
    const onReturn = () => {
      if (document.visibilityState === 'visible') void bring(false);
    };
    document.addEventListener('visibilitychange', onReturn);
    return () => document.removeEventListener('visibilitychange', onReturn);
  }, [bring, isEditable]);

  // The field that had the focus is gone.
  const recordRef = useRef<HTMLParagraphElement>(null);
  useEffect(() => recordRef.current?.focus(), [pageId]);
  const record = pageId === null ? undefined : vault.model.pages.value.get(pageId);
  return (
    <>
      {!isPartial && <p>{t('toInbox', { name: householdName(vault) })}</p>}
      {record && (
        <p ref={recordRef} tabIndex={-1} class={styles.place}>
          {t('toRecord', { name: record.title })}
        </p>
      )}
      {phase.value === 'looking' && <Spinner label={t('looking')} />}
      {phase.value === 'missing' && <Missing />}
      {phase.value === 'ready' && (
        <>
          {!dest && <RecordChoice vault={vault} onChoose={setPageId} />}
          <Items vault={vault} dest={dest} />
        </>
      )}
      <div>
        <Button icon="refresh" onClick={() => void bring(true)}>
          {t('check')}
        </Button>
      </div>
    </>
  );
}

export default function Intake(): VNode {
  const vault = useApp().vault.value;
  return (
    <div class={styles.screen}>
      <h1>{t('title')}</h1>
      {vault && <Screen key={vault.id} vault={vault} />}
    </div>
  );
}
