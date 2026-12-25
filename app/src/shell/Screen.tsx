import { createContext } from 'preact';
import type { RefObject, VNode } from 'preact';
import { useContext, useLayoutEffect } from 'preact/hooks';
import { t } from './strings.ts';

/** The screen that was shown last, or null right after the page has loaded. */
export const LastScreen = createContext<RefObject<string | null>>({ current: null });

/** For a heading, which nobody can reach with the keyboard alone. */
export function focusHeading(heading: HTMLElement | null): void {
  heading?.setAttribute('tabindex', '-1');
  heading?.focus({ preventScroll: true });
}

/**
 * Goes after the content of a screen. It names the document and moves the focus to the heading,
 * except for the first screen, where the browser is still announcing the page itself.
 */
export function ScreenMark(p: { id: string; title: string }): VNode {
  const { id, title } = p;
  const lastRef = useContext(LastScreen);
  useLayoutEffect(() => {
    document.title = t('documentTitle', { title });
  }, [title]);
  useLayoutEffect(() => {
    if (lastRef.current !== null && lastRef.current !== id) {
      focusHeading(
        document.querySelector<HTMLElement>('main h1') ?? document.querySelector('main'),
      );
      scrollTo(0, 0);
    }
    lastRef.current = id;
    return () => {
      // The same screen can come back in another frame, once a household has opened.
      if (document.activeElement?.closest('main')) lastRef.current = '';
    };
  }, [id, lastRef]);
  return <></>;
}
