import { computed } from '@preact/signals';
import type { App } from '../app.ts';
import { uuid } from '../core/ids.ts';
import type { DriveItem } from '../google/drive.ts';
import { archiveMonth } from '../sync/log.ts';
import type { ActivityEvent } from '../vault/formats.ts';
import type { OpenVault } from '../vault/open.ts';
import { groupEvents } from './merge.ts';
import { createReader } from './reader.ts';
import type { History } from './history.ts';
import { followVisits } from './visits.ts';

/** In the app-data folder of each person, where nobody else in the household can look. */
export const VIEWS = 'views.jsonl';

/** Notes every record and file that is opened. The result stops that. */
export function recordViews(app: App): () => void {
  return followVisits(app, (v, { id, kind }) => {
    const event: ActivityEvent = {
      id: uuid(),
      t: new Date(app.clock.now() + app.http.serverOffset()).toISOString(),
      by: v.me,
      type: 'view',
      [kind]: id,
      // One file serves all households of a person.
      data: { vault: v.id },
    };
    // A gap in this list is no reason to disturb anybody.
    app.private
      .log(VIEWS)
      .append(event)
      .catch(() => {});
  });
}

/** The archives, and what a second device wrote before it knew of the file of the first. */
async function otherFiles({ drive }: App): Promise<DriveItem[]> {
  const same: DriveItem[] = [];
  const archives: DriveItem[] = [];
  for await (const item of drive.list('', { space: 'appDataFolder' })) {
    if (item.name === VIEWS) same.push(item);
    else if (archiveMonth(item.name) !== null && item.name.endsWith(`.${VIEWS}`)) {
      archives.push(item);
    }
  }
  return same.length > 1 ? [...same, ...archives] : archives;
}

export interface ViewHistory extends History {
  /** For all households, on all devices. */
  clear(): Promise<void>;
}

const histories = new WeakMap<OpenVault, ViewHistory>();

/** What this person has opened in this household. */
export function viewHistory(v: OpenVault): ViewHistory {
  const known = histories.get(v);
  if (known) return known;
  const { app } = v;
  const log = app.private.log(VIEWS);
  const reader = createReader(app.drive, {
    files: () => otherFiles(app),
    unsent: () => log.read(),
  });
  const { events, refresh } = reader;
  const history: ViewHistory = {
    before: reader.before,
    error: reader.error,
    more: reader.more,
    refresh,
    entries: computed(
      () =>
        events.value && groupEvents(events.value.filter(({ data }) => data?.['vault'] === v.id)),
    ),
    follow() {
      void refresh();
      return () => {};
    },
    async clear() {
      await log.clear();
      await refresh();
    },
  };
  histories.set(v, history);
  return history;
}
