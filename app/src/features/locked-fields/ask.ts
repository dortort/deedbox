import { openDialog } from '../../shell/dialogs.tsx';
import { fieldLock } from '../../vault/fieldLock.ts';
import type { OpenVault } from '../../vault/open.ts';
import { keepPlace } from './place.ts';

let asking: Promise<boolean> | null = null;

/** Whether the sensitive details can be read afterwards. */
export function ask(vault: OpenVault): Promise<boolean> {
  if (fieldLock.peek()) return Promise.resolve(true);
  const restore = keepPlace();
  asking ??= openDialog(() => import('./UnlockDialog.tsx'), { vault }).then((isOpen) => {
    asking = null;
    if (isOpen) restore();
    return isOpen === true;
  });
  return asking;
}
