import type { ComponentChildren, VNode } from 'preact';
import { Button } from './Button.tsx';
import { Dialog } from './Dialog.tsx';
import { t } from './strings.ts';

export interface ConfirmOptions {
  title: string;
  body?: ComponentChildren;
  /** Says what happens, for example 'Move to trash'. */
  confirm: string;
  cancel?: string;
  danger?: boolean;
}

export function ConfirmDialog(
  p: ConfirmOptions & { onConfirm: () => void; onCancel: () => void },
): VNode {
  return (
    <Dialog
      title={p.title}
      size="small"
      onClose={p.onCancel}
      actions={
        <>
          <Button autofocus={p.danger ?? false} onClick={p.onCancel}>
            {p.cancel ?? t('cancel')}
          </Button>
          <Button
            variant={p.danger ? 'danger' : 'primary'}
            autofocus={!p.danger}
            onClick={p.onConfirm}
          >
            {p.confirm}
          </Button>
        </>
      }
    >
      {p.body}
    </Dialog>
  );
}
