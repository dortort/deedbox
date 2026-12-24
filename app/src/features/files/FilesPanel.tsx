import type { VNode } from 'preact';
import { useState } from 'preact/hooks';
import { attempt } from '../../shell/attempt.ts';
import { openDialog } from '../../shell/dialogs.tsx';
import { Link } from '../../shell/router.ts';
import { Button, buttonClass } from '../../ui/Button.tsx';
import { Card } from '../../ui/Card.tsx';
import { Icon } from '../../ui/Icon.tsx';
import { Menu } from '../../ui/Menu.tsx';
import type { MenuItem } from '../../ui/Menu.tsx';
import { SortableList } from '../../ui/SortableList.tsx';
import type { Page } from '../../vault/model.ts';
import type { OpenVault } from '../../vault/open.ts';
import { createFolder, renameFolder, reorderFiles } from '../../vault/ops/files.ts';
import type { FileDest } from '../../vault/ops/files.ts';
import { trashFolderOf } from './changes.tsx';
import { contentsOf } from './contents.ts';
import type { FileEntryView, FolderView } from './contents.ts';
import { FileMenu, FileName } from './FileRow.tsx';
import { addHref } from './places.ts';
import { t } from './strings.ts';
import styles from './files.module.css';

export default function FilesPanel(p: { vault: OpenVault; page: Page }): VNode {
  const { vault, page } = p;
  const [isSorting, setSorting] = useState(false);
  const { entries, slots, count } = contentsOf(vault, page);
  const mayEdit = page.can.canEdit && page.folderId !== null && vault.editable.value;
  const add = { to: 'page', pageId: page.id } as const;

  const items: MenuItem[] = [
    {
      id: 'folder',
      label: t('newFolder'),
      icon: 'folder',
      onSelect: async () => {
        await openDialog(() => import('./NameDialog.tsx'), {
          title: t('newFolder'),
          label: t('folderName'),
          name: '',
          submit: t('create'),
          save: (name) => createFolder(vault, page.id, name),
        });
      },
    },
  ];
  const canSort = mayEdit && count + entries.length > 1;
  if (canSort) {
    items.push({
      id: 'order',
      label: t('changeOrder'),
      icon: 'drag',
      onSelect: () => setSorting(true),
    });
  }
  const buttons = mayEdit && (
    <div class={styles.buttons}>
      {isSorting && canSort ? (
        <Button variant="primary" onClick={() => setSorting(false)}>
          {t('done')}
        </Button>
      ) : (
        <>
          <Link href={addHref(add)} class={buttonClass()}>
            <Icon name="add" />
            {t('add')}
          </Link>
          <Menu label={t('panelActions')} icon="more" iconOnly items={items} />
        </>
      )}
    </div>
  );

  return (
    <Card title={t('files')} actions={buttons}>
      {entries.length === 0 && slots.length === 0 && (
        <p class={styles.muted}>{t('noFilesInRecord')}</p>
      )}
      {isSorting && canSort ? (
        <Sorter vault={vault} page={page} label={t('files')} items={entries} />
      ) : (
        <ul class={styles.rows}>
          {entries.map((entry) =>
            entry.kind === 'folder' ? (
              <Folder key={entry.id} vault={vault} page={page} entry={entry} mayEdit={mayEdit} />
            ) : (
              <FileLine key={entry.id} vault={vault} page={page} entry={entry} />
            ),
          )}
          {slots.map(({ id, label }) => (
            <li key={id} class={styles.row}>
              <span class={styles.icon}>
                <Icon name="folder" />
              </span>
              <div class={styles.about}>
                <span class={styles.slot}>{label}</span>
                <span class={styles.facts}>{t('slotEmpty')}</span>
              </div>
              {mayEdit && <AddLink dest={{ ...add, slot: id }} name={label} />}
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

function FileLine(p: { vault: OpenVault; page: Page; entry: FileEntryView }): VNode {
  const { vault, page, entry } = p;
  const { file, isLinked } = entry;
  const home = vault.model.pages.value.get(file.pageId ?? '');
  return (
    <li class={styles.row}>
      <FileName file={file}>
        {isLinked && (
          <span class={styles.facts}>
            {t('filedIn', { place: home?.title ?? t('sharedWithYou') })}
          </span>
        )}
      </FileName>
      <FileMenu vault={vault} file={file} page={page} />
    </li>
  );
}

function AddLink(p: { dest: FileDest; name: string }): VNode {
  const label = t('addToFolder', { name: p.name });
  return (
    <Link href={addHref(p.dest)} class={buttonClass('quiet')} aria-label={label} title={label}>
      <Icon name="add" />
    </Link>
  );
}

function Folder(p: { vault: OpenVault; page: Page; entry: FolderView; mayEdit: boolean }): VNode {
  const { vault, page, entry, mayEdit } = p;
  const { folder, files, label } = entry;
  const [isOpen, setOpen] = useState(true);
  const items: MenuItem[] = [];
  if (folder.can.canEdit) {
    items.push({
      id: 'rename',
      label: t('renameAction'),
      icon: 'edit',
      onSelect: async () => {
        await openDialog(() => import('./NameDialog.tsx'), {
          title: t('renameFolder'),
          label: t('folderName'),
          name: folder.name,
          submit: t('save'),
          save: (name) => renameFolder(vault, folder.id, name),
        });
      },
    });
  }
  items.push({
    id: 'trash',
    label: t('delete'),
    icon: 'trash',
    danger: true,
    onSelect: () => trashFolderOf(vault, folder, files.length),
  });
  return (
    <li class={styles.folder}>
      <div class={styles.row}>
        <button
          type="button"
          class={styles.toggle}
          aria-expanded={isOpen}
          onClick={() => setOpen(!isOpen)}
        >
          <Icon name={isOpen ? 'chevron-down' : 'chevron-right'} />
          <span class={styles.about}>
            <span class={styles.name}>{label}</span>
            <span class={styles.facts}>{t('fileCount', { n: files.length })}</span>
          </span>
        </button>
        {mayEdit && (
          <>
            <AddLink dest={{ to: 'page', pageId: page.id, folderId: folder.id }} name={label} />
            <Menu label={t('folderActions', { name: label })} icon="more" iconOnly items={items} />
          </>
        )}
      </div>
      {isOpen && (
        <ul class={`${styles.rows} ${styles.inside}`}>
          {files.map((file) => (
            <FileLine key={file.id} vault={vault} page={page} entry={file} />
          ))}
          {files.length === 0 && <li class={styles.muted}>{t('folderEmpty')}</li>}
        </ul>
      )}
    </li>
  );
}

/** The files of a folder have an order of their own inside it. */
function Sorter(p: {
  vault: OpenVault;
  page: Page;
  label: string;
  items: (FileEntryView | FolderView)[];
}): VNode {
  const { vault, page, label, items } = p;
  return (
    <SortableList
      label={label}
      items={items}
      onReorder={(ids) => void attempt(() => reorderFiles(vault, page.id, ids))}
    >
      {(item) => (
        <>
          <span class={styles.name}>{item.label}</span>
          {item.kind === 'folder' && item.files.length > 1 && (
            <Sorter vault={vault} page={page} label={item.label} items={item.files} />
          )}
        </>
      )}
    </SortableList>
  );
}
