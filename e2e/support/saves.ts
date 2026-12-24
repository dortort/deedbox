import { setTimeout } from 'node:timers/promises';
import type { BrowserContext, Page } from '@playwright/test';

declare global {
  interface Window {
    saves?: { hold: () => Promise<unknown>; release: () => void };
  }
}

/** Runs in the page. The app takes a lock of this name for each save, before its time limit starts. */
function gate(): void {
  // Pages without a secure origin, such as an empty popup, have no locks.
  if (!('LockManager' in window)) return;
  type Callback = (lock: Lock | null) => unknown;
  // oxlint-disable-next-line typescript/unbound-method -- it is called with the manager as `this`
  const request = LockManager.prototype.request as (
    this: LockManager,
    name: string,
    options: LockOptions,
    callback: Callback,
  ) => Promise<unknown>;
  const running = new Set<Promise<unknown>>();
  let opened = Promise.resolve();
  let release: (() => void) | undefined;
  LockManager.prototype.request = function (
    this: LockManager,
    name: string,
    options: LockOptions,
    callback: Callback,
  ) {
    if (!name.startsWith('doc:')) return request.call(this, name, options, callback);
    return request.call(this, name, options, async (lock) => {
      await opened;
      const save = Promise.resolve(callback(lock));
      running.add(save);
      try {
        return await save;
      } finally {
        running.delete(save);
      }
    });
  } as typeof LockManager.prototype.request;
  window.saves = {
    hold() {
      opened = new Promise((resolve) => (release = resolve));
      return Promise.allSettled(running);
    },
    release: () => release?.(),
  };
}

export async function gateSaves(context: BrowserContext): Promise<void> {
  await context.addInitScript(gate);
}

async function hold(page: Page): Promise<void> {
  const held = page.evaluate(async () => {
    await window.saves?.hold();
    return true;
  });
  // The page may be closed while nobody waits for this any more.
  held.catch(() => {});
  const reconnect = page.getByRole('button', { name: 'Reconnect' });
  while (!(await Promise.race([held, setTimeout(100, false)]))) {
    // A save whose token was refused waits for the person, who may come only after the jump.
    if (await reconnect.isVisible()) return;
  }
}

/** Lets the saves that are under way finish, and holds back new ones until `body` is done. */
export async function betweenSaves(pages: Page[], body: () => Promise<void>): Promise<void> {
  try {
    await Promise.all(pages.map(hold));
    await body();
  } finally {
    await Promise.all(pages.map((page) => page.evaluate(() => window.saves?.release())));
  }
}
