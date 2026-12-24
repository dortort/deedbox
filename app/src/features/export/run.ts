import { today } from '../../core/dates.ts';
import { safeFileName } from '../../core/fileName.ts';
import { exportHousehold } from '../../export/export.ts';
import type { ExportProgress } from '../../export/export.ts';
import { choosePlace } from '../../export/place.ts';
import { sizeOfExport } from '../../export/plan.ts';
import { t } from '../../export/strings.ts';
import { explain } from '../../shell/attempt.ts';
import { householdName } from '../../shell/households.ts';
import { navigate, route } from '../../shell/router.ts';
import { toast } from '../../shell/toasts.tsx';
import type { OpenVault } from '../../vault/open.ts';
import { begin, SECTION } from './state.ts';

/** For somebody who has gone on to another screen meanwhile. */
function announce(message: string): void {
  if (route.peek().path === '/settings') return;
  toast(message, { action: { label: t('show'), run: () => navigate(SECTION) } });
}

const isDiskFull = (error: unknown) =>
  error instanceof DOMException && error.name === 'QuotaExceededError';

/** Must be called while a click is handled, because the browser may ask where to save the ZIP. */
export async function startExport(v: OpenVault, sensitive: boolean): Promise<void> {
  const run = begin();
  if (!run) return;
  const { show, signal } = run;
  const name = householdName(v);
  const total = sizeOfExport(v, sensitive);
  const fileName = `${safeFileName(name, t('household'))} ${today(v.app.clock.now())}.zip`;
  try {
    const place = await choosePlace(v.app, fileName, total.bytes);
    if (!place || signal.aborted) return;
    show({ state: 'running', progress: null, total });
    const onProgress = (progress: ExportProgress) => show({ state: 'running', progress, total });
    const { missing, zip } = exportHousehold(v, { name, sensitive, onProgress }, signal);
    await place.write(zip, signal);
    v.log({ type: 'vault.export' });
    show({ state: 'done', name: place.name, place: place.kind, missing });
    announce(t(missing.length === 0 ? 'toastDone' : 'toastSome'));
  } catch (error) {
    if (signal.aborted) return;
    console.warn(error);
    const message = isDiskFull(error) ? t('noRoom') : explain(error, t('failed'));
    show({ state: 'failed', message });
    announce(message);
  } finally {
    run.end();
  }
}
