import type { VNode } from 'preact';
import { useState } from 'preact/hooks';
import { Checkbox } from '../../ui/Checkbox.tsx';
import { FormDialog } from '../../ui/FormDialog.tsx';
import { Banner } from '../../ui/Banner.tsx';
import type { Page } from '../../vault/model.ts';
import type { OpenVault } from '../../vault/open.ts';
import { looseFiles, moveBills } from '../../vault/ops/accounts.ts';
import type { Account } from '../../vault/ops/accounts.ts';
import { t } from './strings.ts';

export default function MoveBills(p: {
  vault: OpenVault;
  page: Page;
  account: Account;
  close: (result: true | null) => void;
}): VNode {
  const { vault: v, account } = p;
  const page = v.model.pages.value.get(p.page.id) ?? p.page;
  const files = looseFiles(v, page);
  const [chosen, setChosen] = useState<ReadonlySet<string>>(
    () =>
      new Set(files.filter(({ entry }) => entry?.docType === 'contacts.bill').map(({ id }) => id)),
  );
  const [isMissing, setMissing] = useState(false);

  const wanted = files.filter(({ id }) => chosen.has(id)).map(({ id }) => id);
  const validate = () => {
    setMissing(wanted.length === 0);
    return wanted.length > 0;
  };
  const submit = async () => {
    await moveBills(v, page.id, account.id, wanted);
    p.close(true);
  };
  const toggle = (id: string, isOn: boolean) =>
    setChosen(new Set(isOn ? [...chosen, id] : [...chosen].filter((other) => other !== id)));

  return (
    <FormDialog
      title={t('moveTitle', { name: account.name })}
      submit={t('moveSubmit')}
      failed={t('moveFailed')}
      validate={validate}
      onSubmit={submit}
      onClose={() => p.close(null)}
    >
      {files.length === 0 ? (
        <p>{t('noFiles')}</p>
      ) : (
        <>
          <p>{t('moveHelp')}</p>
          <div>
            {files.map(({ id, item }) => (
              <Checkbox
                key={id}
                label={item.name}
                checked={chosen.has(id)}
                onChange={(isOn) => toggle(id, isOn)}
              />
            ))}
          </div>
        </>
      )}
      {isMissing && wanted.length === 0 && files.length > 0 && (
        <Banner tone="danger">{t('moveNeeded')}</Banner>
      )}
    </FormDialog>
  );
}
