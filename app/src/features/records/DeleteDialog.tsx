import type { VNode } from 'preact';
import { ConfirmDialog } from '../../ui/ConfirmDialog.tsx';
import type { Page } from '../../vault/model.ts';
import type { OpenVault } from '../../vault/open.ts';
import { titleOf } from './names.ts';
import { t } from './strings.ts';

export default function DeleteDialog(p: {
  vault: OpenVault;
  page: Page;
  close: (sure: boolean | null) => void;
}): VNode {
  const { page, vault } = p;
  const isOwn = vault.model.item(page.folderId ?? '')?.capabilities.canTrash === true;
  return (
    <ConfirmDialog
      title={t('deleteTitle', { title: titleOf(page) })}
      body={
        <>
          <p>{isOwn ? t('deleteBody') : t('deleteBodyOther')}</p>
          {isOwn && <p>{t('deleteRestore')}</p>}
        </>
      }
      confirm={t('deleteConfirm')}
      danger
      onConfirm={() => p.close(true)}
      onCancel={() => p.close(null)}
    />
  );
}
