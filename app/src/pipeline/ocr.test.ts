import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { deferred } from '../core/testing.ts';
import { createOcr } from './ocr.ts';

beforeEach(() => {
  vi.useFakeTimers();
  vi.spyOn(console, 'warn').mockImplementation(() => {});
});
afterEach(() => void vi.useRealTimers());

function setup(recognise = async (picture: string) => `words of ${picture}`) {
  const end = vi.fn();
  const start = vi.fn(async () => ({ recognise, end }));
  return { start, end, ocr: createOcr(start) };
}
const { signal } = new AbortController();

it('reads one page after another with one engine, and ends it after a minute of rest', async () => {
  const { start, end, ocr } = setup();
  expect(await Promise.all([ocr('one', signal), ocr('two', signal)])).toEqual([
    'words of one',
    'words of two',
  ]);
  expect(start).toHaveBeenCalledTimes(1);
  await vi.advanceTimersByTimeAsync(59_000);
  expect(end).not.toHaveBeenCalled();
  await vi.advanceTimersByTimeAsync(1000);
  expect(end).toHaveBeenCalledTimes(1);
});

it('gives up in the middle of a page by ending the engine, and the next document gets a new one', async () => {
  const page = deferred<string>();
  const recognise = vi.fn(async (picture: string) => picture).mockReturnValueOnce(page.promise);
  const { start, end, ocr } = setup(recognise);
  const abort = new AbortController();
  const given = ocr('one', abort.signal).catch((error: unknown) => error);
  const next = ocr('two', signal);
  await vi.advanceTimersByTimeAsync(0);
  abort.abort('enough');
  expect(await given).toBe('enough');
  expect(await next).toBe('two');
  expect(end).toHaveBeenCalledTimes(1);
  expect(start).toHaveBeenCalledTimes(2);
});

it('says that it is unavailable when its files cannot be loaded, and tries again next time', async () => {
  const { start, ocr } = setup();
  start.mockRejectedValueOnce(new Error('Network error'));
  await expect(ocr('one', signal)).rejects.toMatchObject({ problem: 'unavailable' });
  expect(await ocr('one', signal)).toBe('words of one');
});
