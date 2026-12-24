import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { createReusable, untilAborted } from './reusable.ts';
import { deferred } from './testing.ts';

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

function setup(start = async () => {}) {
  const ended: number[] = [];
  let count = 0;
  const tool = createReusable({
    start: async () => {
      const id = ++count;
      await start();
      return id;
    },
    end: (id) => void ended.push(id),
    idleMs: 1000,
  });
  return { tool, ended };
}

it('starts one, uses it again, and ends it when nobody has needed it for a while', async () => {
  const { tool, ended } = setup();
  expect(await tool.use(async (id) => id)).toBe(1);
  await vi.advanceTimersByTimeAsync(900);
  expect(await tool.use(async (id) => id)).toBe(1);
  await vi.advanceTimersByTimeAsync(900);
  expect(ended).toEqual([]);
  await vi.advanceTimersByTimeAsync(100);
  expect(ended).toEqual([1]);
  expect(await tool.use(async (id) => id)).toBe(2);
});

it('is never ended during a long use, and serves one at a time', async () => {
  const { tool, ended } = setup();
  const long = deferred();
  const order: string[] = [];
  const first = tool.use(async () => {
    await long.promise;
    order.push('first');
  });
  const second = tool.use(async (id) => void order.push(`second on ${id}`));
  await vi.advanceTimersByTimeAsync(5000);
  expect({ ended, order }).toEqual({ ended: [], order: [] });
  long.resolve();
  await Promise.all([first, second]);
  expect(order).toEqual(['first', 'second on 1']);
});

it('starts again after a start that failed, and after it was ended', async () => {
  const start = vi.fn(async () => {}).mockRejectedValueOnce(new Error('offline'));
  const { tool, ended } = setup(start);
  await expect(tool.use(async (id) => id)).rejects.toThrow('offline');
  expect(await tool.use(async (id) => id)).toBe(2);
  tool.end();
  expect(await tool.use(async (id) => id)).toBe(3);
  expect(ended).toEqual([2]);
});

it('lets go of a caller who gives up while it starts, and keeps what was started', async () => {
  const slow = deferred();
  const { tool, ended } = setup(() => slow.promise);
  const abort = new AbortController();
  const given = tool
    .use(async (id) => id, abort.signal)
    .catch((error: unknown) => (error as Error).message);
  await vi.advanceTimersByTimeAsync(0);
  abort.abort(new Error('enough'));
  expect(await given).toBe('enough');
  slow.resolve();
  expect(await tool.use(async (id) => id)).toBe(1);
  expect(ended).toEqual([]);
});

it('untilAborted takes the first of the two, and refuses a signal that has aborted', async () => {
  const { signal } = new AbortController();
  expect(await untilAborted(Promise.resolve(1), signal)).toBe(1);
  expect(await untilAborted(Promise.resolve(2))).toBe(2);
  const over = AbortSignal.abort(new Error('over'));
  await expect(untilAborted(Promise.resolve(3), over)).rejects.toThrow('over');
});
