import type { GmailAccount } from '../../gmail/rules.ts';
import { accountsOf } from '../../gmail/rules.ts';
import { t } from '../../gmail/strings.ts';
import { formatRelative } from '../../i18n/format.ts';
import { navigate } from '../../shell/router.ts';
import { toast } from '../../shell/toasts.tsx';
import type { GmailRun } from '../../vault/formats.ts';
import type { OpenVault } from '../../vault/open.ts';
import { prefsOf } from '../../vault/privateStore.ts';

function stoppedText(stopped: NonNullable<GmailRun['stopped']>): string {
  switch (stopped) {
    case 'expired':
      return t('stoppedExpired');
    case 'refused':
      return t('notConfigured');
    case 'offline':
      return t('stoppedOffline');
    case 'busy':
      return t('stoppedBusy');
    case 'full':
      return t('stoppedFull');
    case 'failed':
      return t('stoppedFailed');
  }
}

/** The run to talk about. One that followed other rules says nothing about these. */
export const runOf = ({ run, settings }: GmailAccount): GmailRun | null =>
  run?.version === settings.version ? run : null;

const addedIn = ({ mails }: GmailRun): number =>
  mails.flatMap(({ files }) => files).filter(({ outcome }) => outcome === 'added').length;

const foundText = (run: GmailRun): string =>
  addedIn(run) > 0 ? t('resultFiles', { n: addedIn(run) }) : t('resultNothing');

/** How the last import went. */
export function statusText(run: GmailRun | null, now: number): string {
  if (!run) return t('notImported');
  const left = run.left > 0 ? [t('leftOver', { n: run.left })] : [];
  if (run.stopped) return [stoppedText(run.stopped), ...left].join(' ');
  if (run.left > 0) return [t('stoppedEarly'), ...left].join(' ');
  return [t('resultFinished', { time: formatRelative(run.at, now) }), foundText(run)].join(' ');
}

/** For whoever began the import where the result is not shown. */
export function tellResult({ app, id }: OpenVault, email: string): void {
  const account = accountsOf(prefsOf(app).value.peek(), id).find((one) => one.email === email);
  const run = account && runOf(account);
  if (!run) return;
  if (run.stopped || run.left > 0) {
    toast(t('cardDone', { email, result: statusText(run, app.clock.now()) }), {
      action: { label: t('cardSettings'), run: () => navigate('/settings') },
    });
    return;
  }
  toast(t('cardDone', { email, result: foundText(run) }), {
    ...(addedIn(run) > 0 && {
      action: { label: t('cardInbox'), run: () => navigate('/inbox') },
    }),
  });
}
