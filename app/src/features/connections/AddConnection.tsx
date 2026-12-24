import type { VNode } from 'preact';
import { useState } from 'preact/hooks';
import { registryLabel } from '../../i18n/messages.ts';
import { Combobox } from '../../ui/Combobox.tsx';
import { FormDialog } from '../../ui/FormDialog.tsx';
import { TextInput } from '../../ui/TextInput.tsx';
import type { Page } from '../../vault/model.ts';
import type { OpenVault } from '../../vault/open.ts';
import { connect, connectionsOf } from '../../vault/ops/connections.ts';
import { likelyLabel } from '../../vault/ops/connectionsMatch.ts';
import { t } from './strings.ts';

export default function AddConnection(p: {
  vault: OpenVault;
  page: Page;
  close: (result: true | null) => void;
}): VNode {
  const { vault: v, page } = p;
  const pages = v.model.pages.value;
  const known = connectionsOf(pages, page.id);
  const options = [...pages.values()]
    .filter(({ id, doc }) => id !== page.id && !known.get(id) && !doc.archived.v)
    .toSorted((a, b) => a.title.localeCompare(b.title))
    .map(({ id, title, type }) => ({
      value: id,
      label: title,
      ...(type && { hint: registryLabel(type.label) }),
    }));
  const [other, setOther] = useState<string | null>(null);
  /** Null until somebody types one. */
  const [typed, setTyped] = useState<string | null>(null);
  const [isMissing, setMissing] = useState(false);

  const chosen = other === null ? undefined : pages.get(other);
  const label = typed ?? (chosen && likelyLabel(page, chosen)) ?? '';
  const validate = () => {
    setMissing(other === null);
    return other !== null;
  };
  const submit = async () => {
    await connect(v, page.id, other ?? '', label.trim() ? { label: label.trim() } : {});
    p.close(true);
  };

  return (
    <FormDialog
      title={t('addTitle')}
      submit={t('connect')}
      failed={t('failed')}
      validate={validate}
      onSubmit={submit}
      onClose={() => p.close(null)}
    >
      <Combobox
        label={t('record')}
        help={t('recordHelp')}
        error={isMissing && other === null ? t('recordNeeded') : null}
        required
        options={options}
        value={other}
        onChange={setOther}
      />
      <TextInput
        label={t('label')}
        help={t('labelHelp')}
        optional
        autocomplete="off"
        maxLength={60}
        value={label}
        onChange={setTyped}
      />
    </FormDialog>
  );
}
