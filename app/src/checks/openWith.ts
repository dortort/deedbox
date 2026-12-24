import type { App } from '../app.ts';
import type { Launch } from '../shell/launch.ts';
import { editChecks, personalWords, readChecks, setRow, settle } from './runner.ts';
import { prefsOf } from '../vault/privateStore.ts';
import { t } from './strings.ts';

export const OPEN_WITH = 'open-with';

/** A type and not an interface, so that it counts as JSON. */
export type OpenWithState = { fileIds: string[] };

/** Records that Drive has opened the files of the check. False when it was about other files. */
export async function noteLaunch(app: App, launch: Launch): Promise<boolean> {
  if (launch.action !== 'open') return false;
  const row = readChecks(await prefsOf(app).load()).rows[OPEN_WITH];
  const { fileIds } = (row?.state as OpenWithState | null) ?? { fileIds: [] };
  const n = launch.ids.filter((id) => fileIds.includes(id)).length;
  if (row?.outcome !== 'waiting' || n === 0) return false;
  const isWhole = n === fileIds.length;
  const result = {
    outcome: isWhole ? 'confirmed' : 'refused',
    detail: isWhole ? t('openWithAll') : t('openWithSome', { n, all: fileIds.length }),
    data: { asked: fileIds.length, received: n },
  } as const;
  const at = new Date(app.clock.now()).toISOString();
  await editChecks(app, (next) =>
    setRow(next, OPEN_WITH, { ...settle(result, personalWords(app)), at }),
  );
  return true;
}
