import type { VNode } from 'preact';
import { useState } from 'preact/hooks';
import { FormDialog } from '../../ui/FormDialog.tsx';
import { TextInput } from '../../ui/TextInput.tsx';
import { t } from './strings.ts';

export default function RenameDialog(p: {
  title: string;
  close: (title: string | null) => void;
}): VNode {
  const [title, setTitle] = useState(p.title);
  const [isMissing, setMissing] = useState(false);
  return (
    <FormDialog
      title={t('renameFor', { title: p.title || t('unnamed') })}
      size="small"
      submit={t('rename')}
      failed={t('somethingFailed')}
      validate={() => {
        setMissing(!title.trim());
        return title.trim() !== '';
      }}
      onSubmit={async () => p.close(title.trim())}
      onClose={() => p.close(null)}
    >
      <TextInput
        label={t('name')}
        help={t('renameHelp')}
        error={isMissing && !title.trim() ? t('nameMissing') : null}
        required
        autofocus
        autocomplete="off"
        value={title}
        onChange={setTitle}
      />
    </FormDialog>
  );
}
