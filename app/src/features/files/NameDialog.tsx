import type { VNode } from 'preact';
import { useState } from 'preact/hooks';
import { FormDialog } from '../../ui/FormDialog.tsx';
import { TextInput } from '../../ui/TextInput.tsx';
import { t } from './strings.ts';

/** For a new folder, and to rename a folder or file. */
export default function NameDialog(p: {
  title: string;
  label: string;
  help?: string;
  name: string;
  submit: string;
  save: (name: string) => Promise<unknown>;
  close: (isDone: true | null) => void;
}): VNode {
  const [name, setName] = useState(p.name);
  const [isMissing, setMissing] = useState(false);
  return (
    <FormDialog
      title={p.title}
      size="small"
      submit={p.submit}
      failed={t('nameFailed')}
      validate={() => {
        setMissing(!name.trim());
        return name.trim() !== '';
      }}
      onSubmit={async () => {
        await p.save(name.trim());
        p.close(true);
      }}
      onClose={() => p.close(null)}
    >
      <TextInput
        label={p.label}
        required
        autofocus
        autocomplete="off"
        value={name}
        error={isMissing && !name.trim() ? t('nameNeeded') : null}
        {...(p.help !== undefined && { help: p.help })}
        onChange={setName}
      />
    </FormDialog>
  );
}
