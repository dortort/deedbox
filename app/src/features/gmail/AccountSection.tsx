import type { VNode } from 'preact';
import { progress } from '../../gmail/import.ts';
import { aliasOf, changeSuffix, removeAccount } from '../../gmail/rules.ts';
import type { GmailAccount } from '../../gmail/rules.ts';
import { t } from '../../gmail/strings.ts';
import { gmailToken } from '../../google/gmailSessions.ts';
import { formatDate, formatInstant, formatRelative } from '../../i18n/format.ts';
import { today } from '../../core/dates.ts';
import { saveBlob } from '../../preview/download.ts';
import { attempt } from '../../shell/attempt.ts';
import { copy } from '../../shell/clipboard.ts';
import { confirm, openDialog } from '../../shell/dialogs.tsx';
import { Link } from '../../shell/router.ts';
import { toast } from '../../shell/toasts.tsx';
import { Badge } from '../../ui/Badge.tsx';
import type { Tone } from '../../ui/Badge.tsx';
import { Button, buttonClass } from '../../ui/Button.tsx';
import { Icon } from '../../ui/Icon.tsx';
import { Progress } from '../../ui/Progress.tsx';
import { writeCard } from '../../vcard/write.ts';
import type { GmailMail, GmailRun, GmailSettings } from '../../vault/formats.ts';
import type { OpenVault } from '../../vault/open.ts';
import styles from './gmail.module.css';
import { rulesDialog, startImport, useConnect } from './importing.ts';
import { canImport } from './offered.ts';

const PERMISSIONS = 'https://myaccount.google.com/permissions';

function rulesText({ list, lookBack, since }: GmailSettings): string {
  const n = list.senders.length;
  const who =
    list.mode === 'allow'
      ? n === 0
        ? t('summaryAliasOnly')
        : t('summaryAllow', { n })
      : n === 0
        ? t('summaryEverybody')
        : t('summaryBlock', { n });
  switch (lookBack.mode) {
    case 'years':
      return t('summaryYears', { who, n: lookBack.years });
    case 'range':
      return t('summaryRange', {
        who,
        from: formatDate(lookBack.from),
        to: formatDate(lookBack.to),
      });
    case 'new':
      return t('summaryNew', { who, from: formatDate(today(Date.parse(since))) });
  }
}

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
const runOf = ({ run, settings }: GmailAccount): GmailRun | null =>
  run?.version === settings.version ? run : null;

function statusText(run: GmailRun | null, now: number): string {
  if (!run) return t('notImported');
  const left = run.left > 0 ? [t('leftOver', { n: run.left })] : [];
  if (run.stopped) return [stoppedText(run.stopped), ...left].join(' ');
  if (run.left > 0) return [t('stoppedEarly'), ...left].join(' ');
  const added = run.mails.flatMap(({ files }) => files).filter((f) => f.outcome === 'added').length;
  return [
    t('resultFinished', { time: formatRelative(run.at, now) }),
    added > 0 ? t('resultFiles', { n: added }) : t('resultNothing'),
  ].join(' ');
}

const OUTCOMES: Record<GmailMail['files'][number]['outcome'], { tone: Tone; text: () => string }> =
  {
    added: { tone: 'ok', text: () => t('outcomeAdded') },
    known: { tone: 'neutral', text: () => t('outcomeKnown') },
    'not-pdf': { tone: 'warn', text: () => t('outcomeNotPdf') },
    unreadable: { tone: 'warn', text: () => t('outcomeUnreadable') },
  };

function Results(p: { vault: OpenVault; mails: GmailMail[] }): VNode {
  const files = p.vault.model.files.value;
  return (
    <details class={styles.results}>
      <summary>{t('resultMails')}</summary>
      <ul>
        {p.mails.map((mail) => (
          <li key={mail.id}>
            <strong>{mail.subject}</strong>
            <span class={styles.muted}>
              {t('from', { sender: mail.from, date: formatInstant(mail.at) })}
            </span>
            {mail.files.map(({ fileId, name, outcome }, i) => (
              <span key={fileId ?? i} class={styles.file}>
                {fileId !== undefined && files.has(fileId) ? (
                  <Link href={`/f/${fileId}`}>{name}</Link>
                ) : (
                  name
                )}
                <Badge tone={OUTCOMES[outcome].tone}>{OUTCOMES[outcome].text()}</Badge>
              </span>
            ))}
          </li>
        ))}
      </ul>
    </details>
  );
}

function Address(p: { vault: OpenVault; account: GmailAccount }): VNode {
  const { vault } = p;
  const { email, settings } = p.account;
  const alias = aliasOf(email, settings);
  const save = () => {
    const card = {
      isCompany: false,
      name: t('addressContact'),
      aliases: [],
      company: '',
      jobTitle: '',
      phones: [],
      emails: [alias],
      websites: [],
      addresses: [],
      birthDate: '',
      birthday: '',
      notes: '',
    };
    saveBlob(new Blob([writeCard(card)], { type: 'text/vcard' }), t('addressContactFile'));
  };
  const change = async () => {
    const isSure = await confirm({
      title: t('addressChangeTitle'),
      body: <p>{t('addressChangeHelp', { email })}</p>,
      confirm: t('addressChangeConfirm'),
    });
    if (!isSure) return;
    const isChanged = await attempt(() => changeSuffix(vault.app, vault.id, email));
    if (isChanged) toast(t('addressChanged'));
  };
  const test = new URLSearchParams({
    subject: t('addressTestSubject'),
    body: t('addressTestBody'),
  });
  // A plus sign means a space only in web forms, and mail programs show it as it is.
  const mailto = `mailto:${encodeURIComponent(alias)}?${test.toString().replaceAll('+', '%20')}`;
  return (
    <div class={styles.address}>
      <h4>{t('addressTitle')}</h4>
      <code>{alias}</code>
      <p class={styles.muted}>{t('addressHelp')}</p>
      <div class={styles.buttons}>
        <Button icon="copy" onClick={() => void copy(alias, { done: t('addressCopied') })}>
          {t('addressCopy')}
        </Button>
        <Button icon="contacts" onClick={save}>
          {t('addressSave')}
        </Button>
        <a class={buttonClass()} href={mailto}>
          {t('addressTest')}
          <Icon name="external" />
        </a>
        <Button variant="quiet" disabled={!vault.editable.value} onClick={() => void change()}>
          {t('addressChange')}
        </Button>
      </div>
    </div>
  );
}

/** One Gmail account: how the last import went, the rules, and its email-in address. */
export function AccountSection(p: {
  vault: OpenVault;
  account: GmailAccount;
  onRemoved: () => void;
}): VNode {
  const { vault, account } = p;
  const { email, settings } = account;
  const { app, editable } = vault;
  const { busy, connect, problem } = useConnect(app);
  const run = runOf(account);
  const active = progress.value;
  const running = active?.email === email && active.vaultId === vault.id ? active : null;
  const isOpen = gmailToken(app, email) !== null;

  const go = async () => {
    if ((await connect(email)) !== null) startImport(vault, email);
  };
  const change = async () => {
    // It runs only while the mailbox is open. Otherwise the button for it is there.
    if (await openDialog(rulesDialog, { vault, email, settings })) startImport(vault, email);
  };
  const remove = async () => {
    const isSure = await confirm({
      title: t('removeTitle', { email }),
      body: (
        <>
          <p>{t('removeHelp')}</p>
          <p>
            <a href={PERMISSIONS} target="_blank" rel="noopener noreferrer">
              {t('removeLink')}
            </a>
          </p>
        </>
      ),
      confirm: t('removeConfirm'),
      danger: true,
    });
    if (!isSure || !(await attempt(() => removeAccount(app, vault.id, email)))) return;
    toast(t('removed', { email }));
    p.onRemoved();
  };
  return (
    <section class={styles.account} aria-label={email}>
      <h3>{email}</h3>
      <p>{rulesText(settings)}</p>
      <div>
        {running && running.total === null && <Progress label={t('searching', { email })} />}
        {running && running.total !== null && (
          <Progress
            label={t('progress', { email, done: running.done, total: running.total })}
            value={running.done}
            max={Math.max(running.total, 1)}
          />
        )}
        {/* Always there, or a screen reader would not say how the import went. */}
        <p role="status">{!running && statusText(run, app.clock.now())}</p>
      </div>
      {problem && <p role="alert">{problem}</p>}
      <div class={styles.buttons}>
        <Button
          variant="primary"
          busy={busy || running !== null}
          disabled={!canImport(vault)}
          onClick={() => void go()}
        >
          {isOpen ? t('importNow') : t('reconnect')}
        </Button>
        <Button disabled={!editable.value} onClick={() => void change()}>
          {t('rules')}
        </Button>
        <Button variant="quiet" disabled={!editable.value} onClick={() => void remove()}>
          {t('remove')}
        </Button>
      </div>
      {run && run.mails.length > 0 && <Results vault={vault} mails={run.mails} />}
      <Address vault={vault} account={account} />
    </section>
  );
}
