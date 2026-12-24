import { effect, signal } from '@preact/signals';
import type { ReadonlySignal } from '@preact/signals';
import type { JobDef } from '../feature.ts';
import type { OpenVault } from '../vault/open.ts';

export type JobState = {
  status: 'idle' | 'running' | 'failed';
  lastRun: string | null;
  error?: string;
};

export interface Jobs {
  request(id: string): Promise<void>;
  state: ReadonlySignal<Record<string, JobState>>;
  stop(): void;
}

const CHANGE_DELAY = 3000;

interface Deferred {
  promise: Promise<void>;
  resolve: () => void;
  reject: (error: unknown) => void;
}

function defer(): Deferred {
  let settle: Omit<Deferred, 'promise'> | undefined;
  const promise = new Promise<void>((resolve, reject) => {
    settle = { resolve, reject };
  });
  // A run nobody asked for reports its failure in the state only.
  promise.catch(() => {});
  return { promise, ...(settle as Omit<Deferred, 'promise'>) };
}

type Message =
  | { kind: 'join' }
  | { kind: 'state'; state: Record<string, JobState>; newLeader?: true }
  | { kind: 'request'; key: string; id: string }
  | { kind: 'done'; key: string; error?: string };

interface Slot {
  def: JobDef;
  active: Deferred | null;
  next: Deferred | null;
}

function assertNoCircle(slots: ReadonlyMap<string, Slot>): void {
  const visit = (id: string, path: string[]) => {
    if (path.includes(id))
      throw new Error(`Jobs wait for each other: ${[...path, id].join(' > ')}`);
    for (const before of slots.get(id)?.def.after ?? []) visit(before, [...path, id]);
  };
  for (const id of slots.keys()) visit(id, []);
}

const gone = () => new DOMException('The household was closed', 'AbortError');

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export function createJobs(v: OpenVault, defs: JobDef[]): Jobs {
  const { cache, clock, locks } = v.app;
  const allowed = defs.filter((def) => v.role !== 'partial' || def.needs === 'any');
  const slots = new Map<string, Slot>(
    allowed.map((def) => [def.id, { def, active: null, next: null }]),
  );
  assertNoCircle(slots);

  const state = signal<Record<string, JobState>>(
    Object.fromEntries(allowed.map((def) => [def.id, { status: 'idle', lastRun: null }])),
  );
  const stopped = new AbortController();
  const name = `jobs:${v.id}`;
  const channel = new BroadcastChannel(`${cache.name}:${name}`);
  // oxlint-disable-next-line unicorn/require-post-message-target-origin -- a channel has none
  const post = (message: Message) => channel.postMessage(message);
  /** Requests of this tab that another tab has not answered yet. */
  const asked = new Map<string, { id: string; result: Deferred }>();
  let leading = false;

  const report = (id: string, change: JobState) => {
    if (stopped.signal.aborted) return;
    state.value = { ...state.value, [id]: change };
    post({ kind: 'state', state: state.value });
  };

  const run = async (slot: Slot, own: Deferred) => {
    const before = (slot.def.after ?? []).map((id) => slots.get(id));
    const blockers = before.map((other) => (other?.next ?? other?.active)?.promise);
    await Promise.allSettled([...blockers, slot.active?.promise]);
    if (stopped.signal.aborted) return;
    const { id } = slot.def;
    const lastRun = state.value[id]?.lastRun ?? null;
    slot.next = null;
    slot.active = own;
    report(id, { status: 'running', lastRun });
    try {
      await slot.def.run(v, stopped.signal);
      report(id, { status: 'idle', lastRun: new Date(clock.now()).toISOString() });
      own.resolve();
    } catch (error) {
      const ended = new Date(clock.now()).toISOString();
      report(id, { status: 'failed', lastRun: ended, error: messageOf(error) });
      own.reject(error);
    }
    slot.active = null;
  };

  /** Queues all of them before the first one looks for jobs to wait for. */
  const schedule = (ids: string[]): Promise<void>[] => {
    const wanted = ids.flatMap((id) => slots.get(id) ?? []);
    const fresh = wanted.filter((slot) => !slot.next);
    for (const slot of fresh) slot.next = defer();
    const results = wanted.map((slot) => (slot.next as Deferred).promise);
    for (const slot of fresh) void run(slot, slot.next as Deferred);
    return results;
  };

  const scheduleOn = (event: 'open' | 'change') => {
    void schedule(allowed.filter((def) => def.on.includes(event)).map((def) => def.id));
  };

  const watchModel = () => {
    let quiet: AbortController | null = null;
    let first = true;
    const stop = effect(() => {
      const { model } = v;
      const parts = [model.vault, model.pages, model.files, model.folders];
      const system = (['access', 'links', 'score', 'manifest'] as const).map((kind) =>
        model.system(kind),
      );
      // Reading is what subscribes.
      [...parts, ...system].forEach((part) => part.value);
      if (first) {
        first = false;
        return;
      }
      quiet?.abort();
      const mine = new AbortController();
      quiet = mine;
      clock.sleep(CHANGE_DELAY, mine.signal).then(
        () => scheduleOn('change'),
        () => {},
      );
    });
    return () => {
      stop();
      quiet?.abort();
    };
  };

  const answer = (key: string, id: string) => {
    const [result] = schedule([id]);
    result?.then(
      () => !stopped.signal.aborted && post({ kind: 'done', key }),
      (error: unknown) =>
        !stopped.signal.aborted && post({ kind: 'done', key, error: messageOf(error) }),
    );
  };

  channel.addEventListener('message', ({ data }: MessageEvent<Message>) => {
    if (leading) {
      if (data.kind === 'join') post({ kind: 'state', state: state.value });
      if (data.kind === 'request') answer(data.key, data.id);
      return;
    }
    if (data.kind === 'state') {
      state.value = data.state;
      if (!data.newLeader) return;
      for (const [key, { id }] of asked) post({ kind: 'request', key, id });
    } else if (data.kind === 'done') {
      const result = asked.get(data.key)?.result;
      asked.delete(data.key);
      if (data.error === undefined) result?.resolve();
      else result?.reject(new Error(data.error));
    }
  });

  const lead = async () => {
    if (stopped.signal.aborted) return;
    leading = true;
    // What the last leader called running ended with it.
    state.value = Object.fromEntries(
      Object.entries(state.value).map(([id, job]) => [
        id,
        job.status === 'running' ? { ...job, status: 'idle' } : job,
      ]),
    );
    post({ kind: 'state', state: state.value, newLeader: true });
    const unwatch = watchModel();
    scheduleOn('open');
    for (const { id, result } of asked.values()) {
      schedule([id])[0]?.then(result.resolve, result.reject);
    }
    asked.clear();
    await new Promise((resolve) => stopped.signal.addEventListener('abort', resolve));
    unwatch();
    // Another tab must not start a job while this one is still ending it.
    await Promise.allSettled([...slots.values()].flatMap((slot) => slot.active?.promise ?? []));
  };

  post({ kind: 'join' });
  void locks.run(name, lead);

  return {
    state,
    request(id) {
      if (stopped.signal.aborted) return Promise.reject(gone());
      if (!slots.has(id)) return Promise.reject(new Error(`There is no job ${id} for this person`));
      if (leading) return schedule([id])[0] as Promise<void>;
      const key = crypto.randomUUID();
      const result = defer();
      asked.set(key, { id, result });
      post({ kind: 'request', key, id });
      return result.promise;
    },
    stop() {
      if (stopped.signal.aborted) return;
      stopped.abort(gone());
      for (const slot of slots.values()) slot.next?.reject(gone());
      for (const { result } of asked.values()) result.reject(gone());
      channel.close();
    },
  };
}
