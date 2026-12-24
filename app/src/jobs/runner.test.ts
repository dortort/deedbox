import { signal } from '@preact/signals';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Clock } from '../app.ts';
import type { Locks } from '../core/locks.ts';
import type { JobDef } from '../feature.ts';
import type { OpenVault } from '../vault/open.ts';
import { createJobs } from './runner.ts';
import type { Jobs } from './runner.ts';

/** The locks of one browser, shared by its tabs. */
function fakeLocks(): Locks {
  let tail: Promise<unknown> = Promise.resolve();
  return {
    run: (_name, fn) => {
      const result = tail.then(fn);
      tail = result.catch(() => {});
      return result;
    },
  };
}

function fakeClock() {
  const sleepers = new Set<{ until: number; wake: () => void }>();
  let now = Date.parse('2026-12-24T12:00:00.000Z');
  const clock: Clock = {
    now: () => now,
    random: () => 0,
    sleep: (ms, abort) =>
      new Promise((resolve, reject) => {
        const sleeper = { until: now + ms, wake: resolve };
        sleepers.add(sleeper);
        abort?.addEventListener('abort', () => {
          sleepers.delete(sleeper);
          reject(abort.reason as Error);
        });
      }),
  };
  const advance = async (ms: number) => {
    now += ms;
    for (const sleeper of sleepers) {
      if (sleeper.until > now) continue;
      sleepers.delete(sleeper);
      sleeper.wake();
    }
    await settle();
  };
  return { clock, advance };
}

const settle = () => new Promise((resolve) => setTimeout(resolve, 5));

function fakeVault(
  o: {
    role?: OpenVault['role'];
    locks?: Locks;
    clock?: Clock;
    id?: string;
    browser?: string;
  } = {},
) {
  const model = {
    vault: signal(null),
    pages: signal(new Map()),
    files: signal(new Map()),
    folders: signal(new Map()),
    system: () => signal(null),
  };
  const app = {
    cache: { name: o.browser ?? 'deedbox' },
    locks: o.locks ?? fakeLocks(),
    clock: o.clock ?? fakeClock().clock,
  };
  const vault = { id: o.id ?? crypto.randomUUID(), role: o.role ?? 'owner', app, model };
  return { vault: vault as unknown as OpenVault, model };
}

/** A job whose runs end when the test says so. */
function manual(def: Partial<JobDef> & { id: string }) {
  const ends: { ok(): void; fail(message: string): void }[] = [];
  const signals: AbortSignal[] = [];
  const run = vi.fn(
    (_v: OpenVault, abort: AbortSignal) =>
      new Promise<void>((resolve, reject) => {
        signals.push(abort);
        ends.push({ ok: resolve, fail: (message) => reject(new Error(message)) });
      }),
  );
  return { def: { on: ['open'], ...def, run } as JobDef, run, ends, signals };
}

const opened: Jobs[] = [];
function start(vault: OpenVault, defs: JobDef[]): Jobs {
  const jobs = createJobs(vault, defs);
  opened.push(jobs);
  return jobs;
}

afterEach(() => {
  for (const jobs of opened.splice(0)) jobs.stop();
});

describe('one tab', () => {
  it('runs independent jobs at the same time when the vault opens', async () => {
    const a = manual({ id: 'a' });
    const b = manual({ id: 'b' });
    const jobs = start(fakeVault().vault, [a.def, b.def]);
    await settle();
    expect([a.run, b.run].map((run) => run.mock.calls.length)).toEqual([1, 1]);
    expect(jobs.state.value.a).toEqual({ status: 'running', lastRun: null });
    a.ends[0]?.ok();
    await settle();
    expect(jobs.state.value.a).toEqual({ status: 'idle', lastRun: '2026-12-24T12:00:00.000Z' });
    expect(jobs.state.value.b?.status).toBe('running');
  });

  it('orders by `after` in any order of registration, also behind a failure', async () => {
    const drift = manual({ id: 'drift', after: ['grants'] });
    const grants = manual({ id: 'grants' });
    const jobs = start(fakeVault().vault, [drift.def, grants.def]);
    await settle();
    expect(drift.run).not.toHaveBeenCalled();
    grants.ends[0]?.fail('no');
    await settle();
    expect(drift.run).toHaveBeenCalledOnce();
    expect(jobs.state.value.grants).toMatchObject({ status: 'failed', error: 'no' });
  });

  it('ignores an `after` that nobody registered or that this role does not run', async () => {
    const a = manual({ id: 'a', after: ['nobody', 'full-only'], needs: 'any' });
    const fullOnly = manual({ id: 'full-only' });
    start(fakeVault({ role: 'partial' }).vault, [a.def, fullOnly.def]);
    await settle();
    expect(a.run).toHaveBeenCalledOnce();
    expect(fullOnly.run).not.toHaveBeenCalled();
  });

  it('refuses jobs that wait for each other', () => {
    const a = manual({ id: 'a', after: ['b'] });
    const b = manual({ id: 'b', after: ['a'] });
    expect(() => createJobs(fakeVault().vault, [a.def, b.def])).toThrow('a > b > a');
  });

  it('keeps one run and one queued rerun, whatever the number of requests', async () => {
    const a = manual({ id: 'a' });
    const jobs = start(fakeVault().vault, [a.def]);
    await settle();
    const requests = [jobs.request('a'), jobs.request('a'), jobs.request('a')];
    let done = 0;
    for (const request of requests) void request.then(() => done++);
    a.ends[0]?.ok();
    await settle();
    expect(a.run).toHaveBeenCalledTimes(2);
    expect(done).toBe(0);
    a.ends[1]?.ok();
    await Promise.all(requests);
    await settle();
    expect(a.run).toHaveBeenCalledTimes(2);
  });

  it('a request fails with its run, and a later success clears the failure', async () => {
    const a = manual({ id: 'a', on: [] });
    const jobs = start(fakeVault().vault, [a.def]);
    await settle();
    expect(a.run).not.toHaveBeenCalled();
    const first = jobs.request('a');
    await settle();
    a.ends[0]?.fail('Drive said no');
    await expect(first).rejects.toThrow('Drive said no');
    const second = jobs.request('a');
    await settle();
    a.ends[1]?.ok();
    await second;
    expect(jobs.state.value.a?.status).toBe('idle');
    expect(jobs.state.value.a).not.toHaveProperty('error');
    await expect(jobs.request('unknown')).rejects.toThrow('unknown');
  });

  it('runs `change` jobs once, 3 s after the last of several changes', async () => {
    const { clock, advance } = fakeClock();
    const { vault, model } = fakeVault({ clock });
    const a = manual({ id: 'a', on: ['change'] });
    start(vault, [a.def]);
    await settle();
    await advance(5000);
    expect(a.run).not.toHaveBeenCalled();
    model.pages.value = new Map();
    await advance(2000);
    model.files.value = new Map();
    await advance(2000);
    expect(a.run).not.toHaveBeenCalled();
    await advance(1000);
    expect(a.run).toHaveBeenCalledOnce();
  });

  it('stop aborts the runs, rejects what waits and records nothing afterwards', async () => {
    const a = manual({ id: 'a' });
    const jobs = start(fakeVault().vault, [a.def]);
    await settle();
    const waiting = jobs.request('a');
    jobs.stop();
    expect(a.signals[0]?.aborted).toBe(true);
    await expect(waiting).rejects.toMatchObject({ name: 'AbortError' });
    a.ends[0]?.fail('aborted');
    await settle();
    expect(jobs.state.value.a?.status).toBe('running');
    expect(a.run).toHaveBeenCalledOnce();
    await expect(jobs.request('a')).rejects.toMatchObject({ name: 'AbortError' });
  });
});

describe('two tabs', () => {
  function twoTabs(def: Partial<JobDef> = {}) {
    const shared = { locks: fakeLocks(), id: crypto.randomUUID() };
    const one = manual({ id: 'a', ...def });
    const two = manual({ id: 'a', ...def });
    const leader = start(fakeVault(shared).vault, [one.def]);
    const follower = start(fakeVault(shared).vault, [two.def]);
    return { one, two, leader, follower };
  }

  it('runs jobs in one of them and shows the state in both', async () => {
    const { one, two, follower } = twoTabs();
    await settle();
    expect(one.run).toHaveBeenCalledOnce();
    expect(two.run).not.toHaveBeenCalled();
    await expect.poll(() => follower.state.value.a?.status).toBe('running');
    one.ends[0]?.fail('no');
    await expect.poll(() => follower.state.value.a?.status).toBe('failed');
  });

  it('carries a request to the tab that runs the jobs, and its result back', async () => {
    const { one, follower } = twoTabs({ on: [] });
    await settle();
    const good = follower.request('a');
    await expect.poll(() => one.run.mock.calls.length).toBe(1);
    one.ends[0]?.ok();
    await good;
    const bad = follower.request('a');
    await expect.poll(() => one.run.mock.calls.length).toBe(2);
    one.ends[1]?.fail('no');
    await expect(bad).rejects.toThrow('no');
  });

  it('takes over, with the requests that were waiting, when the other tab goes', async () => {
    const { one, two, leader, follower } = twoTabs({ on: [] });
    await settle();
    const request = follower.request('a');
    await expect.poll(() => one.run.mock.calls.length).toBe(1);
    leader.stop();
    one.ends[0]?.fail('aborted');
    await expect.poll(() => two.run.mock.calls.length).toBe(1);
    two.ends[0]?.ok();
    await request;
  });

  it('leaves a request to its own browser when another has the same household open', async () => {
    const id = crypto.randomUUID();
    const locks = fakeLocks();
    const mine = manual({ id: 'a', on: [] });
    const theirs = manual({ id: 'a', on: [] });
    start(fakeVault({ id, locks }).vault, [mine.def]);
    const follower = start(fakeVault({ id, locks }).vault, [mine.def]);
    start(fakeVault({ id, browser: 'theirs' }).vault, [theirs.def]);
    await settle();
    const request = follower.request('a');
    await expect.poll(() => mine.run.mock.calls.length).toBe(1);
    mine.ends[0]?.ok();
    await request;
    await settle();
    expect(theirs.run).not.toHaveBeenCalled();
  });
});
