import type { VNode } from 'preact';
import { useState } from 'preact/hooks';
import { backToInbox, forEach } from '../../inbox/bulk.ts';
import { Combobox } from '../../ui/Combobox.tsx';
import { FormDialog } from '../../ui/FormDialog.tsx';
import { Progress } from '../../ui/Progress.tsx';
import { Select } from '../../ui/Select.tsx';
import type { VaultFile } from '../../vault/model.ts';
import type { OpenVault } from '../../vault/open.ts';
import { moveFile } from '../../vault/ops/files.ts';
import { tell } from './acting.tsx';
import { folderOptions, insideOf, openRecords, recordOption } from './records.ts';
import { t } from './strings.ts';

/** Moves documents out of the Inbox as they are. */
export default function MoveDialog(p: {
  vault: OpenVault;
  files: readonly VaultFile[];
  close: (isDone: true | null) => void;
}): VNode {
  const { close, files, vault } = p;
  const [target, setTarget] = useState<string | null>(null);
  const [inside, setInside] = useState('');
  const [isMissing, setMissing] = useState(false);
  const [done, setDone] = useState<number | null>(null);
  const pages = openRecords(vault);
  const page = pages.find(({ id }) => id === target);
  const folders = folderOptions(vault, page);

  const submit = async () => {
    if (!page) return;
    const dest = { to: 'page', pageId: page.id, ...insideOf(inside) } as const;
    setDone(0);
    const ended = await forEach(files, ({ id }) => moveFile(vault, id, dest), {
      onProgress: setDone,
    });
    setDone(null);
    const n = ended.done.length;
    if (n === 0) throw ended.failed[0];
    tell(t('moved', { n, record: page.title }), ended, () =>
      forEach(ended.done, ({ id }) => backToInbox(vault, id)),
    );
    close(true);
  };

  return (
    <FormDialog
      title={t('moveMany', { n: files.length })}
      submit={t('move')}
      failed={t('moveFailed')}
      validate={() => {
        setMissing(!page);
        return page !== undefined;
      }}
      onSubmit={submit}
      onClose={() => close(null)}
    >
      <p>{t('bulkMoveHelp')}</p>
      <Combobox
        label={t('moveTo')}
        required
        options={pages.map(recordOption)}
        value={target}
        error={isMissing && !page ? t('chooseRecordShort') : null}
        onChange={(value) => {
          setTarget(value);
          setInside('');
        }}
      />
      {folders.length > 1 && (
        <Select
          label={t('folder')}
          required
          value={inside}
          options={folders}
          onChange={setInside}
        />
      )}
      {done !== null && <Progress label={t('moving')} value={done} max={files.length} />}
    </FormDialog>
  );
}
