import { MAX_FILE_BYTES } from '@deedbox/registry/validators.ts';
import type { VNode } from 'preact';
import { useEffect, useId } from 'preact/hooks';
import { useApp } from '../../app.ts';
import { panelsFor } from '../../features.ts';
import { formatBytes } from '../../i18n/format.ts';
import { Lazy } from '../../shell/Lazy.tsx';
import { Link, navigate } from '../../shell/router.ts';
import { ACCEPT } from '../../uploads/accept.ts';
import { destOf, mayAdd } from '../../uploads/dest.ts';
import { chosenFiles } from '../../uploads/folders.ts';
import { clearDone, queue } from '../../uploads/queue.ts';
import { buttonClass } from '../../ui/Button.tsx';
import { Card } from '../../ui/Card.tsx';
import { Combobox } from '../../ui/Combobox.tsx';
import { EmptyState } from '../../ui/EmptyState.tsx';
import { Icon } from '../../ui/Icon.tsx';
import { Progress } from '../../ui/Progress.tsx';
import type { OpenVault } from '../../vault/open.ts';
import type { FileDest } from '../../vault/ops/files.ts';
import { openPages } from '../../vault/rights.ts';
import { addFiles } from './add.ts';
import { checking } from './checking.ts';
import { dropTarget } from './drop.ts';
import { addHref, placeOf } from './places.ts';
import { t } from './strings.ts';
import { UploadList } from './UploadList.tsx';
import styles from './add.module.css';

export default function Add(p: { query: URLSearchParams }): VNode {
  const vault = useApp().vault.value;
  // What is done was on show before, on another visit.
  useEffect(clearDone, []);
  if (!vault) return <h1>{t('add')}</h1>;
  const dest = destOf(p.query);
  return (
    <div class={styles.screen}>
      <h1>{t('add')}</h1>
      {mayAdd(vault, dest) ? (
        <Sources vault={vault} dest={dest} docType={p.query.get('docType')} />
      ) : (
        <NoPlace vault={vault} dest={dest} />
      )}
      {(queue.value.length > 0 || checking.value > 0) && (
        <Card title={t('uploads')}>
          {checking.value > 0 && <Progress label={t('checking', { n: checking.value })} />}
          <UploadList items={queue.value} />
        </Card>
      )}
    </div>
  );
}

function Sources(p: { vault: OpenVault; dest: FileDest; docType: string | null }): VNode {
  const { vault, dest, docType } = p;
  const panels = panelsFor('add.source', { vault, dest, onDone: () => {} });
  const onDone = () => navigate(dest.to === 'page' ? `/p/${dest.pageId}` : '/files');
  return (
    <>
      <div>
        <p>{t('addTo', { place: placeOf(vault, dest) })}</p>
        {dest.to === 'inbox' ? (
          <p class={styles.muted}>{t('addToInboxWhy')}</p>
        ) : (
          <p>
            <Link href={`/p/${dest.pageId}`}>{t('backToRecord')}</Link>
          </p>
        )}
      </div>
      {vault.editable.value ? (
        <Zone vault={vault} dest={dest} docType={docType} />
      ) : (
        <p class={styles.zone}>{t('addOffline')}</p>
      )}
      {panels.map((panel) => (
        <Card key={panel.id} title={panel.title()}>
          <Lazy load={panel.load} props={{ vault, dest, onDone }} />
        </Card>
      ))}
    </>
  );
}

/** Dropping is up to the whole window, so this only shows that it works and has the two inputs. */
function Zone(p: { vault: OpenVault; dest: FileDest; docType: string | null }): VNode {
  const { vault, dest, docType } = p;
  const id = useId();
  const input = (kind: 'files' | 'folder') => (
    <input
      id={`${id}-${kind}`}
      type="file"
      class="visually-hidden"
      multiple
      {...(kind === 'folder' ? { webkitdirectory: true } : { accept: ACCEPT })}
      onChange={(event) => {
        const picked = chosenFiles(event.currentTarget.files ?? []);
        // Choosing the same file again must count as a change.
        event.currentTarget.value = '';
        void addFiles(vault, dest, picked, docType);
      }}
    />
  );
  return (
    <div class={`${styles.zone} ${dropTarget.value ? styles.over : ''}`}>
      <div class={styles.choices}>
        {input('files')}
        <label for={`${id}-files`} class={buttonClass('primary')}>
          <Icon name="upload" />
          {t('chooseFiles')}
        </label>
        {input('folder')}
        <label for={`${id}-folder`} class={buttonClass()}>
          <Icon name="folder" />
          {t('chooseFolder')}
        </label>
      </div>
      <p class={styles.dropHint}>{t('dropHere')}</p>
      <p class={styles.muted}>{t('typesTaken', { size: formatBytes(MAX_FILE_BYTES) })}</p>
    </div>
  );
}

function NoPlace(p: { vault: OpenVault; dest: FileDest }): VNode {
  const { vault, dest } = p;
  const pages = openPages(vault);
  const isThere = dest.to === 'page' && vault.model.pages.value.has(dest.pageId);
  if (pages.length === 0) {
    return (
      <EmptyState icon="lock">
        <p>{isThere ? t('cannotAddHere') : t('cannotAddAnywhere')}</p>
      </EmptyState>
    );
  }
  return (
    <Card>
      <p>
        {dest.to === 'inbox'
          ? t('chooseRecordFirst')
          : isThere
            ? t('cannotAddHere')
            : t('notThere')}
      </p>
      <Combobox
        label={t('chooseRecord')}
        value={null}
        options={pages.map(({ id, title }) => ({ value: id, label: title }))}
        onChange={(pageId) =>
          pageId && navigate(addHref({ to: 'page', pageId }), { replace: true })
        }
      />
    </Card>
  );
}
