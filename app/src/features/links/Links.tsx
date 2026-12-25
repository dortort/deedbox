import type { VNode } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import { useApp } from '../../app.ts';
import { formatInstant, formatRelative } from '../../i18n/format.ts';
import { endLink, linksOf, linkState } from '../../sharing/links.ts';
import type { LinkState } from '../../sharing/links.ts';
import { nowOf, rosterOf } from '../../sharing/roster.ts';
import { explain } from '../../shell/attempt.ts';
import { confirm } from '../../shell/dialogs.tsx';
import { Link } from '../../shell/router.ts';
import { toast } from '../../shell/toasts.tsx';
import { isMissing } from '../../sync/converge.ts';
import { Badge } from '../../ui/Badge.tsx';
import type { Tone } from '../../ui/Badge.tsx';
import { Button, buttonClass } from '../../ui/Button.tsx';
import { EmptyState } from '../../ui/EmptyState.tsx';
import { Icon } from '../../ui/Icon.tsx';
import type { ShareLink } from '../../vault/formats.ts';
import type { OpenVault } from '../../vault/open.ts';
import { copy } from '../../shell/clipboard.ts';
import { t } from './strings.ts';
import { mailto } from './texts.ts';
import styles from './links.module.css';

type Shown = Exclude<LinkState, 'ended'>;

const BADGES = {
  overdue: ['danger', 'overdue'],
  unfinished: ['warn', 'interrupted'],
  making: ['accent', 'making'],
  active: ['ok', 'active'],
  leftover: ['neutral', 'leftover'],
} as const satisfies Record<Shown, [Tone, string]>;

/** What needs somebody comes first. */
const ORDER = Object.keys(BADGES) as LinkState[];
const HALF_MINUTE = 30_000;

/** Goes on, so that a link turns red while somebody looks at it. */
function useNow(v: OpenVault): number {
  const [now, setNow] = useState(() => nowOf(v));
  useEffect(() => {
    const update = () => setNow(nowOf(v));
    const timer = setInterval(update, HALF_MINUTE);
    document.addEventListener('visibilitychange', update);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', update);
    };
  }, [v]);
  return now;
}

export default function Links(): VNode {
  const vault = useApp().vault.value;
  return (
    <div class={styles.screen}>
      <header class={styles.header}>
        <h1>{t('title')}</h1>
        <p class={styles.muted}>{t('intro')}</p>
      </header>
      {vault && <List vault={vault} />}
    </div>
  );
}

function List({ vault }: { vault: OpenVault }): VNode {
  const now = useNow(vault);
  const listRef = useRef<HTMLDivElement>(null);
  const rows = linksOf(vault)
    .map(([id, link]) => ({ id, link, state: linkState(link, now) }))
    .toSorted((a, b) => ORDER.indexOf(a.state) - ORDER.indexOf(b.state));
  const shown = rows.filter(({ state }) => state !== 'ended');
  return (
    <div ref={listRef} tabIndex={-1} class={styles.list}>
      {shown.length === 0 ? (
        <EmptyState icon="link" title={t('empty')}>
          {t('emptyText')}
        </EmptyState>
      ) : (
        <ul class={styles.rows}>
          {shown.map(({ id, link, state }) => (
            <Row
              key={id}
              vault={vault}
              id={id}
              link={link}
              state={state as Shown}
              now={now}
              // Its button is gone, and the focus would be with it.
              onEnded={() => listRef.current?.focus()}
            />
          ))}
        </ul>
      )}
    </div>
  );
}

function nameOf(v: OpenVault, memberId: string): string {
  const member = rosterOf(v)[memberId];
  return member?.name || member?.email || t('noName');
}

/** When the access ends, and who sees to that. */
function endOf(v: OpenVault, link: ShareLink, state: Shown): string {
  const date = formatInstant(link.expiresAt);
  const isGoogle = link.enforcedBy === 'drive';
  switch (state) {
    case 'overdue':
      return t(isGoogle ? 'overdueDrive' : 'overdueApp', { date });
    case 'unfinished':
      return t('interruptedHelp');
    case 'making':
      return t('makingHelp');
    case 'leftover':
      return link.createdBy === v.me
        ? t('leftoverHelpYou')
        : t('leftoverHelp', { name: nameOf(v, link.createdBy) });
    case 'active':
      return `${t('ends', { date })}. ${t(isGoogle ? 'endsDrive' : 'endsApp')}`;
  }
}

function Row(p: {
  vault: OpenVault;
  id: string;
  link: ShareLink;
  state: Shown;
  now: number;
  onEnded: () => void;
}): VNode {
  const { id, link, now, state, vault } = p;
  const [isEnding, setEnding] = useState(false);
  const file = vault.model.files.value.get(link.sourceFileId);
  const name = file?.item.name || link.name || t('document');
  const [tone, label] = BADGES[state];
  const canEnd = state === 'active' || state === 'overdue' || state === 'unfinished';
  // It can be newer than the last tick.
  const when = formatRelative(link.createdAt, Math.max(now, Date.parse(link.createdAt)));

  async function end() {
    const ask = { title: t('endTitle'), body: t('endBody'), confirm: t('end'), danger: true };
    if (!(await confirm(ask))) return;
    setEnding(true);
    try {
      await endLink(vault, id);
      toast(t('ended'));
      p.onEnded();
    } catch (error) {
      console.warn(error);
      const failed = isMissing(error)
        ? t('outOfReach', { name: nameOf(vault, link.createdBy) })
        : t('endFailed');
      toast(explain(error, failed));
    } finally {
      setEnding(false);
    }
  }

  return (
    <li class={`${styles.row} ${state === 'overdue' ? styles.overdue : ''}`}>
      <div class={styles.head}>
        <h2>{file ? <Link href={`/f/${file.id}`}>{name}</Link> : name}</h2>
        <Badge tone={tone}>{t(label)}</Badge>
        {link.passphrase && (
          <Badge>
            <Icon name="lock" />
            {t('locked')}
          </Badge>
        )}
      </div>
      <p>{link.recipient ?? t('anyone')}</p>
      <p class={state === 'overdue' ? styles.alarm : undefined}>{endOf(vault, link, state)}</p>
      <p class={styles.muted}>
        {link.createdBy === vault.me
          ? t('createdByYou', { when })
          : t('createdBy', { name: nameOf(vault, link.createdBy), when })}
      </p>
      {vault.editable.value && canEnd && (
        <div class={styles.buttons}>
          {state === 'active' && (
            <>
              <Button icon="copy" onClick={() => void copy(link.url)}>
                {t('copyLink')}
              </Button>
              <a class={buttonClass()} href={mailto(link)}>
                <Icon name="external" />
                {t('emailLink')}
              </a>
            </>
          )}
          <Button
            variant="danger"
            busy={isEnding}
            aria-label={t('endLinkOf', { name })}
            onClick={() => void end()}
          >
            {t('end')}
          </Button>
        </div>
      )}
    </li>
  );
}
