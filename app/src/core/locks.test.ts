import { expect, it } from 'vitest';
import { deferred, testLocks } from './testing.ts';

const run = async () => 'ran';

it('runs one holder at a time and hands the lock on after a failure', async () => {
  const locks = testLocks();
  const order: string[] = [];
  const gate = deferred();
  const first = locks.run('doc', async () => {
    order.push('first');
    await gate.promise;
    throw new Error('no');
  });
  const second = locks.run('doc', async () => {
    order.push('second');
    return 2;
  });
  await locks.run('other', async () => order.push('other'));
  gate.resolve();
  await expect(first).rejects.toThrow('no');
  expect(await second).toBe(2);
  expect(order).toEqual(['first', 'other', 'second']);
});

it('ifAvailable gives up at once when the lock is taken', async () => {
  const locks = testLocks();
  const gate = deferred();
  const held = locks.run('feed', () => gate.promise);
  expect(await locks.run('feed', run, { ifAvailable: true })).toBeUndefined();
  gate.resolve();
  await held;
  expect(await locks.run('feed', run, { ifAvailable: true })).toBe('ran');
});
