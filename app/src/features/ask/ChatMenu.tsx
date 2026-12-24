import type { VNode } from 'preact';
import type { Chat } from '../../ask/chat.ts';
import { attempt } from '../../shell/attempt.ts';
import { confirm, openDialog } from '../../shell/dialogs.tsx';
import { toast } from '../../shell/toasts.tsx';
import { Menu } from '../../ui/Menu.tsx';
import type { OpenVault } from '../../vault/open.ts';
import { removeChat } from './sessions.ts';
import { t } from './strings.ts';

export function ChatMenu(p: { vault: OpenVault; chat: Chat; onRemoved?: () => void }): VNode {
  const { chat, onRemoved, vault } = p;
  const remove = async () => {
    const isSure = await confirm({
      title: t('removeTitle'),
      body: t('removeBody'),
      confirm: t('removeConfirm'),
      danger: true,
    });
    if (!isSure || !(await attempt(() => removeChat(vault, chat.id), t('removeFailed')))) return;
    toast(t('removed'));
    onRemoved?.();
  };
  return (
    <Menu
      label={t('chatActions')}
      icon="more"
      iconOnly
      items={[
        {
          id: 'rename',
          label: t('rename'),
          icon: 'edit',
          onSelect: async () => {
            await openDialog(() => import('./RenameDialog.tsx'), { vault, chat });
          },
        },
        { id: 'remove', label: t('remove'), icon: 'trash', danger: true, onSelect: remove },
      ]}
    />
  );
}
