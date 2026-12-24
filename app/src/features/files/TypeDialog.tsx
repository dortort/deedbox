import { registry } from '@deedbox/registry';
import type { PageType } from '@deedbox/registry';
import type { VNode } from 'preact';
import { useState } from 'preact/hooks';
import { registryLabel } from '../../i18n/messages.ts';
import { Combobox } from '../../ui/Combobox.tsx';
import { FormDialog } from '../../ui/FormDialog.tsx';
import type { VaultFile } from '../../vault/model.ts';
import type { OpenVault } from '../../vault/open.ts';
import { setFileType } from '../../vault/ops/files.ts';
import { defaultEntry } from '../../vault/ops/record.ts';
import { t } from './strings.ts';

/** The combobox knows no option for nothing. */
const NONE = '';

/** Every type of document, with those of this type of record first. */
function typeOptions(type: PageType | null) {
  const usual = new Set([
    ...(type?.expects ?? []),
    ...(type?.slots ?? []).flatMap(({ accepts }) => accepts),
  ]);
  const all = registry.categories.flatMap(({ documents, label }) =>
    documents.map(({ id, label: name, pageTypes }) => ({
      value: id,
      label: registryLabel(name),
      hint: registryLabel(label),
      isUsual: usual.has(id) || (type !== null && pageTypes.includes(type.id)),
    })),
  );
  const sorted = all.toSorted(
    (a, b) => Number(b.isUsual) - Number(a.isUsual) || a.label.localeCompare(b.label),
  );
  return [{ value: NONE, label: t('noType') }, ...sorted];
}

/** Says what kind of document a file is. */
export default function TypeDialog(p: {
  vault: OpenVault;
  file: VaultFile;
  close: (isDone: true | null) => void;
}): VNode {
  const { close, file, vault } = p;
  const page = vault.model.pages.value.get(file.pageId ?? '');
  const [type, setType] = useState((file.entry ?? defaultEntry(file)).docType ?? NONE);
  return (
    <FormDialog
      title={t('typeOf', { name: file.item.name })}
      size="small"
      submit={t('save')}
      failed={t('typeFailed')}
      onSubmit={async () => {
        await setFileType(vault, file.id, type || null);
        close(true);
      }}
      onClose={() => close(null)}
    >
      <Combobox
        label={t('documentType')}
        help={t('typeHelp')}
        required
        options={typeOptions(page?.type ?? null)}
        value={type}
        onChange={(value) => setType(value ?? NONE)}
      />
    </FormDialog>
  );
}
