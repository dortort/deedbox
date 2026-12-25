import type { VNode } from 'preact';
import { useState } from 'preact/hooks';
import { uuid } from '../../core/ids.ts';
import { FieldInput } from '../../forms/FieldInput.tsx';
import { FormDialog } from '../../ui/FormDialog.tsx';
import { TextArea } from '../../ui/TextArea.tsx';
import { TextInput } from '../../ui/TextInput.tsx';
import { fieldLock, readAccountNumber } from '../../vault/fieldLock.ts';
import type { Page } from '../../vault/model.ts';
import type { OpenVault } from '../../vault/open.ts';
import { saveAccount } from '../../vault/ops/accounts.ts';
import type { Account } from '../../vault/ops/accounts.ts';
import { t } from './strings.ts';

export default function AccountDialog(p: {
  vault: OpenVault;
  page: Page;
  /** Null for a new one. */
  account: Account | null;
  close: (result: true | null) => void;
}): VNode {
  const { vault: v, page, account } = p;
  // Kept over a failed attempt, so that the next one completes the same account.
  const [id] = useState(() => account?.id ?? uuid());
  const [name, setName] = useState(account?.name ?? '');
  const [serviceType, setServiceType] = useState(account?.serviceType ?? '');
  const [notes, setNotes] = useState(account?.notes ?? '');
  const [number, setNumber] = useState<string | null>(null);
  const [isMissing, setMissing] = useState(false);

  const read = readAccountNumber(page, id);
  const isLocked = read.state === 'locked' || (v.model.locked.value && !fieldLock.value);
  const validate = () => {
    setMissing(!name.trim());
    return name.trim() !== '';
  };
  const submit = async () => {
    await saveAccount(v, page.id, id, {
      name: name.trim(),
      serviceType: serviceType.trim(),
      notes: notes.trim(),
      ...(number !== null && { number: number.trim() }),
    });
    p.close(true);
  };

  return (
    <FormDialog
      title={account ? t('editTitle', { name: account.name }) : t('addTitle')}
      submit={t('save')}
      failed={t('saveFailed')}
      validate={validate}
      onSubmit={submit}
      onClose={() => p.close(null)}
    >
      <TextInput
        label={t('name')}
        help={t('nameHelp')}
        error={isMissing && !name.trim() ? t('nameNeeded') : null}
        required
        autocomplete="off"
        maxLength={100}
        value={name}
        onChange={setName}
      />
      <TextInput
        label={t('serviceType')}
        help={t('serviceTypeHelp')}
        optional
        autocomplete="off"
        maxLength={60}
        value={serviceType}
        onChange={setServiceType}
      />
      {isLocked ? (
        <TextInput
          label={t('number')}
          help={t('numberLocked')}
          disabled
          value=""
          onChange={() => {}}
        />
      ) : (
        <FieldInput
          def={{ key: 'number', label: t('number'), kind: 'text', sensitive: true }}
          value={number ?? (read.state === 'value' ? read.v : null)}
          onChange={(value) => setNumber((value as string | null) ?? '')}
        />
      )}
      <TextArea label={t('notes')} optional value={notes} onChange={setNotes} />
    </FormDialog>
  );
}
