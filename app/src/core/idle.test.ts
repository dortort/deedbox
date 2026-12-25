import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { onIdle } from './idle.ts';

const MINUTE = 60_000;

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

function watch(ms: number) {
  const target = new EventTarget();
  const fn = vi.fn();
  const stop = onIdle(ms, fn, target);
  return { fn, stop, touch: (type = 'keydown') => target.dispatchEvent(new Event(type)) };
}

it('tells once when nobody has touched the page for the time', () => {
  const { fn } = watch(5 * MINUTE);
  vi.advanceTimersByTime(5 * MINUTE - 1);
  expect(fn).not.toHaveBeenCalled();
  vi.advanceTimersByTime(1);
  expect(fn).toHaveBeenCalledTimes(1);
  vi.advanceTimersByTime(60 * MINUTE);
  expect(fn).toHaveBeenCalledTimes(1);
});

it('starts the time again at every touch', () => {
  const { fn, touch } = watch(5 * MINUTE);
  for (const type of ['pointerdown', 'pointermove', 'keydown', 'wheel', 'touchstart']) {
    vi.advanceTimersByTime(4 * MINUTE);
    touch(type);
  }
  vi.advanceTimersByTime(5 * MINUTE - 1);
  expect(fn).not.toHaveBeenCalled();
  vi.advanceTimersByTime(1);
  expect(fn).toHaveBeenCalledTimes(1);
});

it('tells again after the person has come back and gone', () => {
  const { fn, touch } = watch(5 * MINUTE);
  vi.advanceTimersByTime(5 * MINUTE);
  touch();
  vi.advanceTimersByTime(5 * MINUTE);
  expect(fn).toHaveBeenCalledTimes(2);
});

it('tells at the first touch after a sleep that held the timer back', () => {
  const { fn, touch } = watch(5 * MINUTE);
  vi.setSystemTime(Date.now() + 60 * MINUTE);
  touch();
  expect(fn).toHaveBeenCalledTimes(1);
  vi.advanceTimersByTime(5 * MINUTE - 1);
  expect(fn).toHaveBeenCalledTimes(1);
  vi.advanceTimersByTime(1);
  expect(fn).toHaveBeenCalledTimes(2);
});

it('tells nothing more once it is stopped', () => {
  const { fn, stop, touch } = watch(5 * MINUTE);
  stop();
  vi.advanceTimersByTime(10 * MINUTE);
  touch();
  vi.advanceTimersByTime(10 * MINUTE);
  expect(fn).not.toHaveBeenCalled();
});
