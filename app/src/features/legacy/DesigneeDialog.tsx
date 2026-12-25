import { normaliseField } from '@deedbox/registry/fields.ts';
import type { VNode } from 'preact';
import { useState } from 'preact/hooks';
import { registryLabel } from '../../i18n/messages.ts';
import { isSameAddress } from '../../legacy/designee.ts';
import type { Designee } from '../../legacy/designee.ts';
import { rosterOf } from '../../sharing/roster.ts';
import { Combobox } from '../../ui/Combobox.tsx';
import { FormDialog } from '../../ui/FormDialog.tsx';
import { TextInput } from '../../ui/TextInput.tsx';
import { readField } from '../../vault/fieldLock.ts';
import type { Page } from '../../vault/model.ts';
import type { OpenVault } from '../../vault/open.ts';
import { name as nameSomebody } from './setup.ts';
import { t } from './strings.ts';

const PEOPLE = ['family.person', 'contacts.person'];

function emailOf(text: string): string | null {
  try {
    return normaliseField({ key: 'email', label: '', kind: 'email' }, text) as string | null;
  } catch {
    return null;
  }
}

function knownEmail(page: Page): string | null {
  const read = readField(page, 'email');
  return read.state === 'value' && typeof read.v === 'string' ? read.v : null;
}

export default function DesigneeDialog(p: {
  vault: OpenVault;
  designee: Designee | null;
  close: (result: true | null) => void;
}): VNode {
  const { designee, vault: v } = p;
  const [pageId, setPageId] = useState(designee?.member.pageId ?? null);
  const [name, setName] = useState(designee?.member.name ?? '');
  const [typed, setTyped] = useState(designee?.member.email ?? '');
  const [isTried, setTried] = useState(false);
  const people = [...v.model.pages.value.values()]
    .filter(({ doc, type }) => PEOPLE.includes(type?.id ?? '') && !doc.archived.v)
    .toSorted((a, b) => a.title.localeCompare(b.title));
  const email = emailOf(typed);
  const isOwn = email !== null && isSameAddress(rosterOf(v)[v.me]?.email ?? '', email);

  const choose = (id: string | null) => {
    setPageId(id);
    const page = people.find((person) => person.id === id);
    if (!page) return;
    setName(page.title);
    setTyped(knownEmail(page) ?? '');
  };
  const validate = () => {
    setTried(true);
    return name.trim() !== '' && email !== null && !isOwn;
  };
  const submit = async () => {
    await nameSomebody(v, { name: name.trim(), email: email ?? '', pageId });
    p.close(true);
  };

  return (
    <FormDialog
      title={t(designee ? 'dialogChange' : 'dialogNew')}
      submit={t('save')}
      failed={t('failed')}
      validate={validate}
      onSubmit={submit}
      onClose={() => p.close(null)}
    >
      <p>{t('dialogHelp')}</p>
      {designee?.agreement.confirmedAt && v.driveId === null && (
        <p>{t('dialogOther', { name: designee.member.name || designee.member.email })}</p>
      )}
      {people.length > 0 && (
        <Combobox
          label={t('person')}
          help={t('personHelp')}
          optional
          options={people.map(({ id, title, type }) => ({
            value: id,
            label: title,
            hint: registryLabel(type?.label ?? ''),
          }))}
          value={pageId}
          onChange={choose}
        />
      )}
      <TextInput
        label={t('personName')}
        required
        autocomplete="off"
        value={name}
        error={isTried && name.trim() === '' ? t('personNameNeeded') : null}
        onChange={setName}
      />
      <TextInput
        label={t('email')}
        type="email"
        help={t('emailHelp')}
        required
        autocomplete="off"
        value={typed}
        error={isTried ? (email === null ? t('emailNeeded') : isOwn ? t('emailOwn') : null) : null}
        onChange={setTyped}
      />
    </FormDialog>
  );
}
