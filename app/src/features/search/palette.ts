import type { App } from '../../app.ts';
import { appLock } from '../../lock/appLock.ts';
import { openDialog } from '../../shell/dialogs.tsx';
import { route } from '../../shell/router.ts';

export const FIELD_ID = 'search-field';

export function shortcutLabel(platform: string = navigator.platform): string {
  return /^(Mac|iP)/.test(platform) ? '⌘K' : 'Ctrl+K';
}

export async function openPalette(): Promise<void> {
  const run = await openDialog(() => import('./PaletteDialog.tsx'), {});
  run?.();
}

/** Binds Ctrl+K, or ⌘K on a Mac. The result undoes it. */
export function bindShortcut(app: App, open: () => Promise<void> = openPalette): () => void {
  let isOpen = false;
  const onKeyDown = (event: KeyboardEvent) => {
    const isShortcut =
      event.key.toLowerCase() === 'k' &&
      event.ctrlKey !== event.metaKey &&
      !event.altKey &&
      !event.shiftKey;
    const isLocked = (appLock.peek()?.state.peek() ?? 'open') !== 'open';
    if (!isShortcut || isLocked || app.vault.peek() === null) return;
    // The browser has a search of its own on these keys.
    event.preventDefault();
    if (route.peek().path === '/search') {
      document.getElementById(FIELD_ID)?.focus();
      return;
    }
    // Leaving a dialog for another screen would lose what was typed into it.
    if (isOpen || document.querySelector('dialog[open]')) return;
    isOpen = true;
    void open().finally(() => {
      isOpen = false;
    });
  };
  addEventListener('keydown', onKeyDown);
  return () => removeEventListener('keydown', onKeyDown);
}
