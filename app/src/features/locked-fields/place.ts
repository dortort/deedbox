const CONTROLS = 'button, a[href], input, select, textarea';
/** By then the screen has followed. */
const WAIT_MS = 5000;

/**
 * Unlocking a value or setting up takes away the button that began it, and the focus with it. The
 * focus then goes to what stands in its place.
 */
export function keepPlace(): () => void {
  const from = document.activeElement;
  const around: Element[] = [];
  for (let at = from?.parentElement; at && at !== document.body; at = at.parentElement) {
    around.push(at);
  }
  return () => {
    if (around.length === 0) return;
    const restore = () => {
      if (from?.isConnected || document.activeElement !== document.body) return;
      const place = around.find((element) => element.isConnected);
      place?.querySelector<HTMLElement>(CONTROLS)?.focus();
    };
    const watch = new MutationObserver(restore);
    watch.observe(document.body, { childList: true, subtree: true });
    setTimeout(() => watch.disconnect(), WAIT_MS);
    restore();
  };
}
