import { createContext } from 'preact';
import type { RefObject, VNode } from 'preact';
import { useContext, useLayoutEffect } from 'preact/hooks';
import { t } from './strings.ts';

/** The screen that was shown last, or null right after the page has loaded. */
export const LastScreen = createContext<RefObject<string | null>>({ current: null });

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
      const target =
        document.querySelector<HTMLElement>('main h1') ?? document.querySelector('main');
      target?.setAttribute('tabindex', '-1');
      target?.focus({ preventScroll: true });
      scrollTo(0, 0);
    }
    lastRef.current = id;
  }, [id, lastRef]);
  return <></>;
}
