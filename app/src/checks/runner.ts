import { computed, signal, untracked } from '@preact/signals';
import type { ReadonlySignal } from '@preact/signals';
import type { App } from '../app.ts';
import type { Json } from '../core/json.ts';
import { GoogleError } from '../google/http.ts';
import { isMissing } from '../sync/converge.ts';
import type { PrefsDoc } from '../vault/formats.ts';
import type { Probe, ProbeContext, ProbeResult } from './probe.ts';
import { redact } from './redact.ts';
import { t } from './strings.ts';

export const FOLDER_NAME = 'Deedbox checks';

export interface Answer {
  yes: boolean;
  hour?: string;
}

/** What one probe has found and left, kept in `prefs.json` under `ui.checks`. */
export interface Row {
  /** Null while it runs for the first time. */
  outcome: ProbeResult['outcome'] | null;
  detail: string;
  /** Without personal data. */
  data: Json;
  link: string | null;
  at: string;
  state: Json;
  answers: Record<string, Answer>;
  /** There is something to clean up. */
  left: boolean;
}

export interface ChecksState {
  folderId: string | null;
  rows: Record<string, Row>;
}

export interface Checks {
  state: ReadonlySignal<ChecksState>;
  /** The probes at work, running or cleaning up. */
  busy: ReadonlySignal<ReadonlySet<string>>;
  load(): Promise<void>;
  /** Calls the probe before it returns, for one that opens a window. */
  run(id: string, input?: string): Promise<void>;
  /** The automatic ones, one after the other. */
  runAll(): Promise<void>;
  answer(id: string, questionId: string, answer: Answer): Promise<void>;
  /** Rejects when something could not be deleted. It can then be repeated. */
  cleanUp(id: string): Promise<void>;
  cleanUpAll(): Promise<void>;
  stop(): void;
}

const EMPTY: Row = {
  outcome: null,
  detail: '',
  data: null,
  link: null,
  at: '',
  state: null,
  answers: {},
  left: false,
};

export const prefsOf = (app: App) => app.private.doc<PrefsDoc>('prefs.json');

export function readChecks(prefs: PrefsDoc | undefined): ChecksState {
  const kept = prefs?.ui?.['checks']?.v as Partial<ChecksState> | null | undefined;
  return { folderId: kept?.folderId ?? null, rows: kept?.rows ?? {} };
}

/** Each change starts from what the document holds then, so probes that run together do not mix. */
export async function editChecks(app: App, change: (state: ChecksState) => void): Promise<void> {
  await prefsOf(app).edit((e, current) => {
    const next = structuredClone(readChecks(current));
    change(next);
    e.set(['ui', 'checks'], next as unknown as Json);
  });
}

export function setRow(state: ChecksState, id: string, patch: Partial<Row>): void {
  state.rows[id] = { ...EMPTY, ...state.rows[id], ...patch };
}

export const isAutomatic = (probe: Probe): boolean => probe.needs === undefined;

export function personalWords(app: App, input = ''): string[] {
  const auth = app.auth.state.peek();
  const account = auth.status === 'signed-out' ? null : auth.account;
  const root = app.vault.peek();
  return [
    input,
    ...(account ? [account.email, account.name, account.memberId] : []),
    ...(account?.name.split(/\s+/) ?? []),
    ...(root ? [root.model.vault.peek()?.name.v ?? ''] : []),
  ];
}

/** Turns what a probe returned, or was rejected with, into what is kept. */
export function settle(result: ProbeResult, personal: readonly string[]) {
  const { outcome, detail, data = null, link = null } = result;
  return { outcome, detail: redact(detail, personal), data: redact(data, personal), link };
}

export function outcomeOf(
  probe: Probe,
  answers: Row['answers'],
): 'waiting' | 'confirmed' | 'refused' {
  const given = (probe.questions ?? []).map(({ id }) => answers[id]);
  if (given.some((answer) => answer === undefined)) return 'waiting';
  return given.every((answer) => answer?.yes) ? 'confirmed' : 'refused';
}

export function createChecks(app: App, probes: readonly Probe[], shared = ''): Checks {
  const busy = signal<ReadonlySet<string>>(new Set());
  const prefs = prefsOf(app);
  const state = computed(() => readChecks(prefs.value.value));
  const stopped = new AbortController();
  let making: Promise<string> | null = null;

  const now = () => new Date(app.clock.now()).toISOString();
  const update = (id: string, patch: Partial<Row>) =>
    editChecks(app, (next) => setRow(next, id, patch));

  async function makeFolder(): Promise<string> {
    const known = untracked(() => state.value.folderId);
    if (known !== null) {
      try {
        if (!(await app.drive.get(known)).trashed) return known;
      } catch (error) {
        if (!isMissing(error)) throw error;
      }
    }
    const [id = ''] = await app.drive.ids(1);
    // Kept first, so that a folder never exists without somebody who knows it.
    await editChecks(app, (next) => void (next.folderId = id));
    await app.drive.createFolder({ id, name: FOLDER_NAME, parents: ['root'] });
    return id;
  }

  async function folder(): Promise<string> {
    const mine = (making ??= makeFolder());
    try {
      return await mine;
    } finally {
      if (making === mine) making = null;
    }
  }

  function contextOf(id: string, input = ''): ProbeContext {
    return {
      app,
      vault: app.vault.peek(),
      input,
      shared,
      state: untracked(() => state.value.rows[id]?.state ?? null),
      keep: (kept) => update(id, { state: kept, left: true }),
      async folder() {
        await update(id, { left: true });
        return folder();
      },
      signal: stopped.signal,
    };
  }

  async function occupied(id: string, work: () => Promise<void>): Promise<void> {
    if (busy.peek().has(id)) return;
    busy.value = new Set([...busy.peek(), id]);
    try {
      await work();
    } finally {
      busy.value = new Set([...busy.peek()].filter((other) => other !== id));
    }
  }

  async function runProbe(probe: Probe, input: string): Promise<void> {
    let result: ProbeResult;
    try {
      result = await probe.run(contextOf(probe.id, input));
    } catch (error) {
      if (stopped.signal.aborted) return;
      const reason = error instanceof GoogleError ? error.message : String(error);
      result = { outcome: 'failed', detail: t('failed', { reason }) };
    }
    const found = settle(result, personalWords(app, input));
    await update(probe.id, { ...found, at: now(), answers: {} });
  }

  async function cleanUp(id: string): Promise<void> {
    const row = readChecks(await prefs.load()).rows[id];
    if (!row?.left) return;
    await probes.find((probe) => probe.id === id)?.cleanup?.(contextOf(id));
    const finish = (next: ChecksState) => {
      // Without an answer there is nothing to report.
      if (next.rows[id]?.outcome === 'waiting') delete next.rows[id];
      else if (next.rows[id]) setRow(next, id, { left: false });
    };
    let last: string | null = null;
    await editChecks(app, (next) => {
      const others = Object.entries(next.rows).filter(([other]) => other !== id);
      last = others.some(([, { left }]) => left) ? null : next.folderId;
      setRow(next, id, { state: null, link: null });
      // It stays marked until the folder is gone, so that a failure can be repeated.
      if (last === null) finish(next);
    });
    if (last === null) return;
    try {
      await app.drive.delete(last);
    } catch (error) {
      if (!isMissing(error)) throw error;
    }
    await editChecks(app, (next) => {
      if (next.folderId === last) next.folderId = null;
      finish(next);
    });
  }

  function run(id: string, input = ''): Promise<void> {
    const probe = probes.find((other) => other.id === id);
    if (!probe) return Promise.reject(new RangeError(`no probe ${id}`));
    return occupied(id, () => runProbe(probe, input));
  }

  const cleanUpOne = (id: string) => occupied(id, () => cleanUp(id));

  return {
    state,
    busy,

    async load() {
      await prefs.load();
    },

    run,

    async runAll() {
      for (const probe of probes.filter(isAutomatic)) {
        if (stopped.signal.aborted) return;
        await run(probe.id);
      }
    },

    async answer(id, questionId, answer) {
      const probe = probes.find((other) => other.id === id);
      if (!probe) return;
      let outcome: Row['outcome'] = 'waiting';
      await editChecks(app, (next) => {
        const answers = { ...next.rows[id]?.answers, [questionId]: answer };
        outcome = outcomeOf(probe, answers);
        setRow(next, id, { answers, outcome });
      });
      if (outcome !== 'waiting') await cleanUpOne(id);
    },

    cleanUp: cleanUpOne,

    async cleanUpAll() {
      const left = Object.entries(untracked(() => state.value.rows)).filter(([, row]) => row.left);
      for (const [id] of left) await cleanUpOne(id);
    },

    stop: () => stopped.abort(),
  };
}
