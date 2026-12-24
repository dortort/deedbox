import { expect, it } from 'vitest';
import { createLimit } from './limit.ts';
import { deferred } from './testing.ts';

function task() {
  const { promise, resolve } = deferred();
  const state = { started: false, finish: resolve };
  return Object.assign(state, {
    run: () => {
      state.started = true;
      return promise;
    },
  });
}

it('runs the rest in order as places come free, also after a failure', async () => {
  const limit = createLimit(1);
  const [a, b, c] = [task(), task(), task()];
  const failed = limit(async () => {
    await a.run();
    throw new Error('no');
  });
  const second = limit(b.run);
  const third = limit(c.run);
  await Promise.resolve();
  expect([a.started, b.started]).toEqual([true, false]);
  a.finish();
  await expect(failed).rejects.toThrow('no');
  expect([b.started, c.started]).toEqual([true, false]);
  b.finish();
  await second;
  c.finish();
  await third;
});

it('an abort gives up the place in the queue', async () => {
  const limit = createLimit(1);
  const [a, b, c] = [task(), task(), task()];
  const first = limit(a.run);
  const abort = new AbortController();
  const second = limit(b.run, abort.signal);
  const third = limit(c.run);
  abort.abort(new Error('stop'));
  await expect(second).rejects.toThrow('stop');
  await expect(limit(b.run, abort.signal)).rejects.toThrow('stop');
  a.finish();
  await first;
  c.finish();
  await third;
  expect([b.started, c.started]).toEqual([false, true]);
});
