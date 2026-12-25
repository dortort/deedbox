import type { App } from '../app.ts';
import type { Launch } from '../shell/launch.ts';
import { editChecks, personalWords, readChecks, setRow, settle } from './runner.ts';
import { prefsOf } from '../vault/privateStore.ts';
import { t } from './strings.ts';

export const OPEN_WITH = 'open-with';

/** A type and not an interface, so that it counts as JSON. */
export type OpenWithState = { fileIds: string[] };

/** How many files the check waits for, and how many of them Drive has just opened. */
async function receivedIn(app: App, launch: Launch): Promise<{ all: number; n: number }> {
  const row = readChecks(await prefsOf(app).load()).rows[OPEN_WITH];
  if (launch.action !== 'open' || row?.outcome !== 'waiting') return { all: 0, n: 0 };
  const { fileIds } = (row.state as OpenWithState | null) ?? { fileIds: [] };
  return { all: fileIds.length, n: launch.ids.filter((id) => fileIds.includes(id)).length };
}

/** For whoever opens the files of a household, which these are not. */
export async function isForCheck(app: App, launch: Launch): Promise<boolean> {
  return (await receivedIn(app, launch)).n > 0;
}

/** Records that Drive has opened the files of the check. False when it was about other files. */
export async function noteLaunch(app: App, launch: Launch): Promise<boolean> {
  const { all, n } = await receivedIn(app, launch);
  if (n === 0) return false;
  const isWhole = n === all;
  const result = {
    outcome: isWhole ? 'confirmed' : 'refused',
    detail: isWhole ? t('openWithAll') : t('openWithSome', { n, all }),
    data: { asked: all, received: n },
  } as const;
  const at = new Date(app.clock.now()).toISOString();
  await editChecks(app, (next) =>
    setRow(next, OPEN_WITH, { ...settle(result, personalWords(app)), at }),
  );
  return true;
}
