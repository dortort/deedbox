import type { VNode } from 'preact';
import { useState } from 'preact/hooks';
import type { SlotProps } from '../../feature.ts';
import { formatDate } from '../../i18n/format.ts';
import { attempt } from '../../shell/attempt.ts';
import { confirm, openDialog } from '../../shell/dialogs.tsx';
import { Link, navigate } from '../../shell/router.ts';
import { Button } from '../../ui/Button.tsx';
import { Icon } from '../../ui/Icon.tsx';
import { Masked } from '../../ui/Masked.tsx';
import { Menu } from '../../ui/Menu.tsx';
import type { MenuItem } from '../../ui/Menu.tsx';
import { readAccountNumber, requestUnlock } from '../../vault/fieldLock.ts';
import type { Page, VaultFile } from '../../vault/model.ts';
import type { OpenVault } from '../../vault/open.ts';
import {
  accountsOf,
  billsFolderOf,
  canHaveFolders,
  ensureBillsFolder,
  filesIn,
  removeAccount,
} from '../../vault/ops/accounts.ts';
import type { Account } from '../../vault/ops/accounts.ts';
import { nameKey } from '../../vault/ops/connectionsMatch.ts';
import { t } from './strings.ts';
import styles from './AccountsPanel.module.css';

const MOST = 3;

function AccountNumber(p: { page: Page; accountId: string }): VNode | null {
  const read = readAccountNumber(p.page, p.accountId);
  if (read.state === 'empty') return null;
  const unlock = requestUnlock.value;
  return (
    <div class={styles.number}>
      <span class={styles.muted}>{t('number')}</span>
      {read.state === 'value' ? (
        <Masked label={t('number')} value={read.v} />
      ) : (
        <span class={styles.locked}>
          <Icon name="lock" />
          {t('locked')}
          {unlock && (
            <Button variant="quiet" onClick={() => void unlock()}>
              {t('unlock')}
            </Button>
          )}
        </span>
      )}
    </div>
  );
}

function Bills(p: { bills: readonly VaultFile[] }): VNode {
  const { bills } = p;
  const [all, setAll] = useState(false);
  if (bills.length === 0) return <p class={styles.muted}>{t('noBills')}</p>;
  return (
    <>
      <ul class={styles.bills}>
        {(all ? bills : bills.slice(0, MOST)).map(({ id, item }) => (
          <li key={id}>
            <Icon name="file" />
            <Link href={`/f/${id}`}>{item.name}</Link>
            <span class={styles.muted}>{formatDate(item.createdTime.slice(0, 10))}</span>
          </li>
        ))}
      </ul>
      {!all && bills.length > MOST && (
        <div>
          <Button variant="quiet" onClick={() => setAll(true)}>
            {t('showAll', { n: bills.length })}
          </Button>
        </div>
      )}
    </>
  );
}

function Entry(p: { vault: OpenVault; page: Page; account: Account; canEdit: boolean }): VNode {
  const { vault: v, page, account, canEdit } = p;
  const { id, name, serviceType, notes } = account;
  const saysMore = serviceType !== '' && nameKey(serviceType) !== nameKey(name);
  const folder = billsFolderOf(v, page.id, account);
  const bills = folder ? filesIn(v, folder.id) : [];

  const remove = async () => {
    const isSure = await confirm({
      title: t('removeTitle', { name }),
      body: <p>{t('removeBody')}</p>,
      confirm: t('remove'),
      danger: true,
    });
    if (isSure) await attempt(() => removeAccount(v, page.id, id), t('removeFailed'));
  };
  const items: MenuItem[] = [
    {
      id: 'edit',
      label: t('edit'),
      icon: 'edit',
      onSelect: () =>
        void openDialog(() => import('./AccountDialog.tsx'), { vault: v, page, account }),
    },
    { id: 'remove', label: t('remove'), icon: 'trash', danger: true, onSelect: remove },
  ];

  return (
    <li class={styles.account}>
      <div class={styles.head}>
        <div>
          <h3>{name}</h3>
          {saysMore && <p class={styles.muted}>{serviceType}</p>}
        </div>
        {canEdit && <Menu icon="more" iconOnly label={t('actions', { name })} items={items} />}
      </div>
      <AccountNumber page={page} accountId={id} />
      {notes && <p class={styles.notes}>{notes}</p>}
      <Bills bills={bills} />
      {canEdit && folder && (
        <div class={styles.buttons}>
          <Button
            icon="upload"
            aria-label={t('addBillTo', { name })}
            onClick={() =>
              navigate(
                `/add?${new URLSearchParams({ page: page.id, folder: folder.id, docType: 'contacts.bill' })}`,
              )
            }
          >
            {t('addBill')}
          </Button>
          <Button
            variant="quiet"
            aria-label={t('moveTo', { name })}
            onClick={() =>
              void openDialog(() => import('./MoveBills.tsx'), { vault: v, page, account })
            }
          >
            {t('move')}
          </Button>
        </div>
      )}
      {canEdit && !folder && canHaveFolders(v, page) && (
        <div>
          <Button
            icon="folder"
            onClick={() => void attempt(() => ensureBillsFolder(v, page.id, id), t('folderFailed'))}
          >
            {t('makeFolder')}
          </Button>
        </div>
      )}
    </li>
  );
}

export default function AccountsPanel({ vault: v, page }: SlotProps['page.section']): VNode {
  const canEdit = v.editable.value && page.can.canEdit;
  const accounts = accountsOf(page);
  return (
    <div class={styles.panel}>
      {accounts.length === 0 ? (
        <p class={styles.muted}>{canEdit ? t('empty') : t('emptyReadOnly')}</p>
      ) : (
        <ul class={styles.list}>
          {accounts.map((account) => (
            <Entry key={account.id} vault={v} page={page} account={account} canEdit={canEdit} />
          ))}
        </ul>
      )}
      {canEdit && (
        <div>
          <Button
            icon="add"
            onClick={() =>
              void openDialog(() => import('./AccountDialog.tsx'), {
                vault: v,
                page,
                account: null,
              })
            }
          >
            {t('add')}
          </Button>
        </div>
      )}
    </div>
  );
}
