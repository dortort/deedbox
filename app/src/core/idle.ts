/** What shows that somebody is there. */
export const TOUCHES = ['pointerdown', 'pointermove', 'keydown', 'wheel', 'touchstart'] as const;

/** Calls `fn` each time nobody has touched the page for `ms`. Returns the way to stop. */
export function onIdle(ms: number, fn: () => void, target: EventTarget = window): () => void {
  let last = Date.now();
  let timer: ReturnType<typeof setTimeout> | undefined;

  function wait(left: number): void {
    timer = setTimeout(check, left);
  }
  function check(): void {
    timer = undefined;
    const left = last + ms - Date.now();
    if (left > 0) wait(left);
    else fn();
  }
  function touched(): void {
    const now = Date.now();
    // A sleeping computer holds timers back, so a touch can come first although the time is long up.
    if (timer !== undefined && now - last >= ms) {
      clearTimeout(timer);
      timer = undefined;
      fn();
    }
    last = now;
    if (timer === undefined) wait(ms);
  }

  const options = { capture: true, passive: true };
  for (const type of TOUCHES) target.addEventListener(type, touched, options);
  wait(ms);
  return () => {
    clearTimeout(timer);
    for (const type of TOUCHES) target.removeEventListener(type, touched, options);
  };
}
