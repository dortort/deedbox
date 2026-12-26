import { hasTyped, isSetAside } from '../core/unsaved.ts';
import { focusHeading } from '../shell/Screen.tsx';

/** What had the focus last, also when it was made to lose it. */
export function followFocus(root: HTMLElement): () => HTMLElement | null {
  let last: HTMLElement | null = null;
  root.addEventListener('focusin', ({ target }) => (last = target as HTMLElement));
  return () => last;
}

/** Hides the app without closing it, because what somebody has typed is stored nowhere yet. */
export function setAside(
  root: HTMLElement,
  lastFocus: () => HTMLElement | null,
): { place: HTMLElement; bringBack: () => void } | null {
  if (!hasTyped.peek()) return null;
  const focused = lastFocus();
  const { title } = document;
  const place = document.createElement('div');
  root.after(place);
  isSetAside.value = true;
  root.hidden = true;
  root.inert = true;
  const bringBack = () => {
    place.remove();
    root.hidden = false;
    root.inert = false;
    document.title = title;
    isSetAside.value = false;
    // Once the dialogs are open again, which take the focus themselves.
    setTimeout(() => {
      if (focused?.isConnected) focused.focus();
      else focusHeading(root.querySelector('h1'));
    });
  };
  return { place, bringBack };
}
