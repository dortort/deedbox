import type { VNode } from 'preact';
import { useId, useState } from 'preact/hooks';
import { attempt } from '../../shell/attempt.ts';
import { Button } from '../../ui/Button.tsx';
import { Dialog } from '../../ui/Dialog.tsx';
import { TextInput } from '../../ui/TextInput.tsx';
import { t } from './strings.ts';

/** For a new folder, and to rename a folder or file. Stays open when saving fails. */
export default function NameDialog(p: {
  title: string;
  label: string;
  help?: string;
  name: string;
  submit: string;
  save: (name: string) => Promise<unknown>;
  close: (isDone: true | null) => void;
}): VNode {
  const id = useId();
  const [name, setName] = useState(p.name);
  const [error, setError] = useState<string | null>(null);
  const [isBusy, setBusy] = useState(false);

  const submit = async (event: Event) => {
    event.preventDefault();
    if (isBusy) return;
    if (!name.trim()) {
      setError(t('nameNeeded'));
      return;
    }
    setBusy(true);
    if (await attempt(() => p.save(name.trim()))) p.close(true);
    else setBusy(false);
  };

  return (
    <Dialog
      title={p.title}
      size="small"
      onClose={() => p.close(null)}
      actions={
        <>
          <Button onClick={() => p.close(null)}>{t('cancel')}</Button>
          <Button type="submit" form={id} variant="primary" busy={isBusy}>
            {p.submit}
          </Button>
        </>
      }
    >
      <form id={id} noValidate onSubmit={(event) => void submit(event)}>
        <TextInput
          label={p.label}
          required
          autofocus
          autocomplete="off"
          value={name}
          error={error}
          {...(p.help !== undefined && { help: p.help })}
          onChange={(value) => {
            setName(value);
            setError(null);
          }}
        />
      </form>
    </Dialog>
  );
}
