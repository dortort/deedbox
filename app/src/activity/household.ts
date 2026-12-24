import { computed, untracked } from '@preact/signals';
import type { App } from '../app.ts';
import type { DriveItem } from '../google/drive.ts';
import { archiveMonth, createLog } from '../sync/log.ts';
import type { Log } from '../sync/log.ts';
import { createWake } from '../sync/wake.ts';
import { activityFile } from '../vault/bootstrap.ts';
import type { ActivityEvent } from '../vault/formats.ts';
import type { OpenVault } from '../vault/open.ts';
import type { History } from './history.ts';
import { driveEdits, groupEvents } from './merge.ts';
import type { Trace } from './merge.ts';
import { createReader } from './reader.ts';
import { VIEWS } from './views.ts';

/** Long enough for the event of a change to be stored on this device. */
const SETTLES_MS = 300;

const nowOf = ({ app }: OpenVault) => app.clock.now() + app.http.serverOffset();

function traceOf(
  { createdTime, id, lastModifyingUser, modifiedTime }: DriveItem,
  rest: Pick<Trace, 'kind' | 'page' | 'files'>,
): Trace {
  const by = lastModifyingUser?.permissionId ?? '';
  return { id, createdAt: createdTime, modifiedAt: modifiedTime, by, ...rest };
}

function tracesOf({ model }: OpenVault): Trace[] {
  const records = [...model.pages.value.values()].flatMap(({ doc, id, recordId }) => {
    const item = model.item(recordId);
    const files = Object.keys(doc.files);
    return item ? [traceOf(item, { kind: 'record', page: id, files })] : [];
  });
  const files = [...model.files.value.values()].map(({ item, pageId }) =>
    traceOf(item, { kind: 'file', page: pageId }),
  );
  return [...records, ...files];
}

/** Partial members have no log, and cannot see those of others. */
function membersWithLog({ model }: OpenVault): Set<string> {
  const live = model.items('activity').filter(({ name }) => archiveMonth(name) === null);
  return new Set(live.map(({ name }) => name.replace(/\.jsonl$/, '')));
}

export function hasLog(v: OpenVault, memberId: string): boolean {
  return membersWithLog(v).has(memberId);
}

function withDriveEdits(v: OpenVault, events: readonly ActivityEvent[], before: string | null) {
  const found = driveEdits(events, tracesOf(v), { now: nowOf(v), logged: membersWithLog(v) });
  const shown = found.filter(({ t }) => before === null || t.slice(0, 7) > before);
  return [...events, ...shown].toSorted((a, b) => (a.t < b.t ? -1 : a.t > b.t ? 1 : 0));
}

function createHistory(v: OpenVault): History {
  const { app, model } = v;
  const reader = createReader(app.drive, {
    files: async () => untracked(() => model.items('activity')),
    unsent: () => app.cache.events(v.id),
  });
  const { before, error, events, more, refresh } = reader;
  return {
    before,
    error,
    more,
    refresh,
    entries: computed(
      () => events.value && groupEvents(withDriveEdits(v, events.value, before.value)),
    ),
    follow() {
      const wake = createWake(app.clock, () => void refresh());
      void refresh();
      let isFirst = true;
      // Not only the logs, because an event of this device is not on Drive for a while.
      const watched = computed(() => [
        model.items('activity'),
        model.pages.value,
        model.files.value,
      ]);
      return watched.subscribe(() => {
        if (!isFirst) wake(app.clock.now() + SETTLES_MS);
        isFirst = false;
      });
    },
  };
}

const histories = new WeakMap<OpenVault, History>();

/** One for the household, so that its screens read every log once. */
export function householdHistory(v: OpenVault): History {
  let history = histories.get(v);
  if (!history) histories.set(v, (history = createHistory(v)));
  return history;
}

const logs = new WeakMap<OpenVault, Log>();

function ownLog(v: OpenVault): Log | undefined {
  const file = activityFile(v);
  if (file && !logs.has(v)) {
    logs.set(v, createLog(v.app, { fileId: file.id, vaultId: v.id, space: 'drive' }));
  }
  return logs.get(v);
}

/** A tab that is closed sends nothing, and the others would wait until this person comes back. */
export function flushWhenHidden(
  app: Pick<App, 'private' | 'vault'>,
  page: Document = document,
): () => void {
  const flush = () => {
    if (page.visibilityState !== 'hidden') return;
    const v = app.vault.peek();
    // Without a household there is nobody whose events these could be.
    if (!v) return;
    for (const log of [app.private.log(VIEWS), ownLog(v)]) void log?.flush().catch(() => {});
  };
  page.addEventListener('visibilitychange', flush);
  return () => page.removeEventListener('visibilitychange', flush);
}
