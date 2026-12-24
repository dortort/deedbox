import type { VNode } from 'preact';
import { useState } from 'preact/hooks';
import { renameChat } from '../../ask/chat.ts';
import type { Chat } from '../../ask/chat.ts';
import { FormDialog } from '../../ui/FormDialog.tsx';
import { TextInput } from '../../ui/TextInput.tsx';
import type { OpenVault } from '../../vault/open.ts';
import { t } from './strings.ts';

export default function RenameDialog(p: {
  vault: OpenVault;
  chat: Chat;
  close: (result: true | null) => void;
}): VNode {
  const { chat, close, vault } = p;
  const [name, setName] = useState(chat.title);
  const [isMissing, setMissing] = useState(false);
  return (
    <FormDialog
      title={t('renameTitle')}
      size="small"
      submit={t('save')}
      failed={t('renameFailed')}
      validate={() => {
        setMissing(!name.trim());
        return name.trim() !== '';
      }}
      onSubmit={async () => {
        await renameChat(vault.app, chat.id, name.trim());
        close(true);
      }}
      onClose={() => close(null)}
    >
      <TextInput
        label={t('name')}
        required
        maxLength={120}
        value={name}
        onChange={setName}
        error={isMissing ? t('nameMissing') : null}
      />
    </FormDialog>
  );
}
