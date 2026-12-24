import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { browserClock } from './clock.ts';

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

it('sleeps for the time asked', async () => {
  const start = browserClock.now();
  const slept = browserClock.sleep(3000);
  await vi.advanceTimersByTimeAsync(2999);
  await expect(Promise.race([slept, Promise.resolve('still asleep')])).resolves.toBe(
    'still asleep',
  );
  await vi.advanceTimersByTimeAsync(1);
  await slept;
  expect(browserClock.now() - start).toBe(3000);
});

it('wakes with the reason of the abort and leaves no timer', async () => {
  const abort = new AbortController();
  const slept = browserClock.sleep(3000, abort.signal);
  abort.abort(new Error('enough'));
  await expect(slept).rejects.toThrow('enough');
  await expect(browserClock.sleep(1, abort.signal)).rejects.toThrow('enough');
  expect(vi.getTimerCount()).toBe(0);
});
