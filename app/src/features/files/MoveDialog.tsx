import type { VNode } from 'preact';
import { useId, useState } from 'preact/hooks';
import { categoryOf } from '@deedbox/registry';
import { registryLabel } from '../../i18n/messages.ts';
import { toast } from '../../shell/toasts.tsx';
import { Button } from '../../ui/Button.tsx';
import { Combobox } from '../../ui/Combobox.tsx';
import { Dialog } from '../../ui/Dialog.tsx';
import { Select } from '../../ui/Select.tsx';
import type { VaultFile } from '../../vault/model.ts';
import type { OpenVault } from '../../vault/open.ts';
import { linkFile, moveFile } from '../../vault/ops/files.ts';
import type { FileDest } from '../../vault/ops/files.ts';
import { attemptEach } from './changes.tsx';
import { foldersOf } from './contents.ts';
import { linkedPages, openPages, placeOf } from './places.ts';
import { t } from './strings.ts';
import styles from './files.module.css';

const INBOX = 'inbox:';

/** Moves files to any record, folder or the Inbox, or shows one file in a second record. */
export default function MoveDialog(p: {
  vault: OpenVault;
  files: readonly VaultFile[];
  mode: 'move' | 'link';
  close: (isDone: true | null) => void;
}): VNode {
  const { vault, files, mode, close } = p;
  const id = useId();
  const [only] = files.length === 1 ? files : [];
  const [target, setTarget] = useState(mode === 'move' ? (only?.pageId ?? null) : null);
  const [inside, setInside] = useState(only?.folderId ? `folder:${only.folderId}` : '');
  const [error, setError] = useState<string | null>(null);
  const [isBusy, setBusy] = useState(false);

  const taken =
    mode === 'link' && only ? [only.pageId, ...linkedPages(vault, only.id).map((l) => l.id)] : [];
  const pages = openPages(vault).filter((page) => !taken.includes(page.id));
  const options = pages.map(({ id: value, title, category }) => {
    const hint = registryLabel(categoryOf(category)?.label ?? '');
    return { value, label: title, hint };
  });
  if (mode === 'move' && vault.role !== 'partial') {
    options.unshift({ value: INBOX, label: t('inbox'), hint: '' });
  }

  const page = pages.find((found) => found.id === target);
  const folders = page ? foldersOf(vault, page.id) : [];
  const slots = (page?.type?.slots ?? []).filter((s) => !folders.some((f) => f.slot === s.id));
  const folderOptions = [
    { value: '', label: t('noFolder') },
    ...folders.map((folder) => ({ value: `folder:${folder.id}`, label: folder.name })),
    ...slots.map((slot) => ({ value: `slot:${slot.id}`, label: registryLabel(slot.folder) })),
  ];
  const chosen = folderOptions.some(({ value }) => value === inside) ? inside : '';

  const submit = async (event: Event) => {
    event.preventDefault();
    if (isBusy) return;
    if (!page && target !== INBOX) {
      setError(t('chooseRecord'));
      return;
    }
    setBusy(true);
    const [kind = '', partId = ''] = chosen.split(/:(.*)/s);
    const dest: FileDest = page
      ? {
          to: 'page',
          pageId: page.id,
          ...(kind && { [kind === 'slot' ? 'slot' : 'folderId']: partId }),
        }
      : { to: 'inbox' };
    const n = await attemptEach(files, (file) =>
      mode === 'link' && page ? linkFile(vault, file.id, page.id) : moveFile(vault, file.id, dest),
    );
    if (n === 0) {
      setBusy(false);
      return;
    }
    const place = placeOf(vault, dest);
    toast(mode === 'link' ? t('shownIn', { place }) : t('moved', { n, place }));
    close(true);
  };

  const name = only?.item.name ?? '';
  const title = only ? t('moveTitle', { name }) : t('moveTitleMany', { n: files.length });
  return (
    <Dialog
      title={mode === 'link' ? t('keepAlsoTitle', { name }) : title}
      onClose={() => close(null)}
      actions={
        <>
          <Button onClick={() => close(null)}>{t('cancel')}</Button>
          <Button type="submit" form={id} variant="primary" busy={isBusy}>
            {mode === 'link' ? t('show') : t('move')}
          </Button>
        </>
      }
    >
      {mode === 'link' && <p>{t('keepAlsoHelp')}</p>}
      <form id={id} noValidate onSubmit={(event) => void submit(event)} class={styles.form}>
        <Combobox
          label={mode === 'link' ? t('record') : t('moveTo')}
          required
          options={options}
          value={target}
          error={error}
          onChange={(value) => {
            setTarget(value);
            setInside('');
            setError(null);
          }}
        />
        {mode === 'move' && page && folderOptions.length > 1 && (
          <Select
            label={t('folder')}
            required
            value={chosen}
            options={folderOptions}
            onChange={setInside}
          />
        )}
      </form>
    </Dialog>
  );
}
