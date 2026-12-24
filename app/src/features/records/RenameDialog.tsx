import type { VNode } from 'preact';
import { useId, useState } from 'preact/hooks';
import { Button } from '../../ui/Button.tsx';
import { Dialog } from '../../ui/Dialog.tsx';
import { TextInput } from '../../ui/TextInput.tsx';
import { t } from './strings.ts';

export default function RenameDialog(p: {
  title: string;
  close: (title: string | null) => void;
}): VNode {
  const formId = useId();
  const [title, setTitle] = useState(p.title);
  const [isMissing, setMissing] = useState(false);
  return (
    <Dialog
      title={t('renameFor', { title: p.title || t('unnamed') })}
      size="small"
      onClose={() => p.close(null)}
      actions={
        <>
          <Button onClick={() => p.close(null)}>{t('cancel')}</Button>
          <Button variant="primary" type="submit" form={formId}>
            {t('rename')}
          </Button>
        </>
      }
    >
      <form
        id={formId}
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          if (title.trim()) p.close(title.trim());
          else setMissing(true);
        }}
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
      </form>
    </Dialog>
  );
}
