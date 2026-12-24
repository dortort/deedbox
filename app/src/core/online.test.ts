import { expect, it } from 'vitest';
import { followConnection, online } from './online.ts';

it('follows what the browser says about its connection, until it is stopped', () => {
  const target = new EventTarget();
  let connected = false;
  const say = (now: boolean) => {
    connected = now;
    target.dispatchEvent(new Event(now ? 'online' : 'offline'));
  };
  expect(online.value).toBe(true);
  const stop = followConnection(target, () => connected);
  expect(online.value).toBe(false);
  say(true);
  expect(online.value).toBe(true);
  stop();
  say(false);
  expect(online.value).toBe(true);
});
