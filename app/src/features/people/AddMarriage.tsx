import type { VNode } from 'preact';
import { useState } from 'preact/hooks';
import { pageType } from '@deedbox/registry';
import { uuid } from '../../core/ids.ts';
import { registryLabel } from '../../i18n/messages.ts';
import { navigate } from '../../shell/router.ts';
import { Button } from '../../ui/Button.tsx';
import { Combobox } from '../../ui/Combobox.tsx';
import { DateInput } from '../../ui/DateInput.tsx';
import { Dialog } from '../../ui/Dialog.tsx';
import { FormDialog } from '../../ui/FormDialog.tsx';
import { Select } from '../../ui/Select.tsx';
import type { Page } from '../../vault/model.ts';
import type { OpenVault } from '../../vault/open.ts';
import { addMarriage, MARRIAGE } from './marriage.ts';
import { t } from './strings.ts';

const kinds = (pageType(MARRIAGE)?.fields.find(({ key }) => key === 'kind')?.options ?? []).map(
  ({ value, label }) => ({ value, label: registryLabel(label) }),
);

export default function AddMarriage(p: {
  vault: OpenVault;
  page: Page;
  close: (result: true | null) => void;
}): VNode {
  const { vault: v, page } = p;
  const pages = v.model.pages.value;
  const people = [...pages.values()]
    .filter(({ id, type, doc, can }) => {
      return type?.id === 'family.person' && id !== page.id && can.canEdit && !doc.archived.v;
    })
    .toSorted((a, b) => a.title.localeCompare(b.title));
  // Kept over a failed attempt, so that the next one completes the same record.
  const [id] = useState(uuid);
  const [partnerId, setPartner] = useState<string | null>(null);
  const [kind, setKind] = useState('');
  const [date, setDate] = useState('');
  const [isMissing, setMissing] = useState(false);
  const partner = people.find((person) => person.id === partnerId);

  if (people.length === 0) {
    return (
      <Dialog
        title={t('marriage')}
        onClose={() => p.close(null)}
        actions={<Button onClick={() => p.close(null)}>{t('close')}</Button>}
      >
        <p>{t('noPartner')}</p>
      </Dialog>
    );
  }

  const validate = () => {
    setMissing(!partner);
    return partner !== undefined;
  };
  const submit = async () => {
    if (!partner) return;
    await addMarriage(v, { id, spouses: [page, partner], kind, date });
    p.close(true);
    navigate(`/p/${id}`);
  };

  return (
    <FormDialog
      title={t('marriage')}
      submit={t('create')}
      failed={t('marriageFailed')}
      validate={validate}
      onSubmit={submit}
      onClose={() => p.close(null)}
    >
      <p>{t('marriageHelp')}</p>
      <Combobox
        label={t('partner')}
        error={isMissing && !partner ? t('partnerNeeded') : null}
        required
        options={people.map((person) => ({ value: person.id, label: person.title }))}
        value={partnerId}
        onChange={setPartner}
      />
      <Select label={t('marriageKind')} optional options={kinds} value={kind} onChange={setKind} />
      <DateInput label={t('marriageDate')} optional value={date} onChange={setDate} />
    </FormDialog>
  );
}
