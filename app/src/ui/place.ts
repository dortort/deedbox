import { useLayoutEffect } from 'preact/hooks';
import type { RefObject } from 'preact';

const GAP = 4;
const MARGIN = 8;

/** Puts a popover below its anchor, or above when there is more room, and always inside the window. */
export function place(
  anchor: Element,
  popover: HTMLElement,
  o: { matchWidth?: boolean } = {},
): void {
  const a = anchor.getBoundingClientRect();
  const { scrollTop, style } = popover;
  style.minWidth = o.matchWidth ? `${a.width}px` : '';
  style.maxHeight = '';
  const { width, height } = popover.getBoundingClientRect();
  const below = innerHeight - a.bottom - GAP - MARGIN;
  const above = a.top - GAP - MARGIN;
  const goesUp = height > below && above > below;
  const room = goesUp ? above : below;
  style.maxHeight = `${room}px`;
  style.top = `${goesUp ? a.top - GAP - Math.min(height, room) : a.bottom + GAP}px`;
  style.left = `${Math.max(MARGIN, Math.min(a.left, innerWidth - width - MARGIN))}px`;
  // Without its limit for a moment, it had nothing to scroll and went back to the top.
  popover.scrollTop = scrollTop;
}

/** Keeps an open popover at its anchor while the page scrolls or its own content changes size. */
export function usePlacement(
  open: boolean,
  anchor: RefObject<Element | null>,
  popover: RefObject<HTMLElement | null>,
  o: { matchWidth?: boolean } = {},
): void {
  const { matchWidth = false } = o;
  useLayoutEffect(() => {
    if (!open) return;
    const update = () => {
      if (anchor.current && popover.current) place(anchor.current, popover.current, { matchWidth });
    };
    update();
    const resized = new ResizeObserver(update);
    if (popover.current) resized.observe(popover.current);
    const onScroll = (event: Event) => {
      if (event.target !== popover.current) update();
    };
    addEventListener('scroll', onScroll, { capture: true, passive: true });
    addEventListener('resize', update);
    return () => {
      resized.disconnect();
      removeEventListener('scroll', onScroll, { capture: true });
      removeEventListener('resize', update);
    };
  }, [open, anchor, popover, matchWidth]);
}
