import type { ComponentChildren, RefObject, VNode } from 'preact';
import { useEffect, useId, useRef } from 'preact/hooks';
import { formatDate, formatRelative } from '../../i18n/format.ts';
import { ruleOf } from '../../reminders/autoJob.ts';
import { Link } from '../../shell/router.ts';
import { Badge } from '../../ui/Badge.tsx';
import { Button } from '../../ui/Button.tsx';
import { EmptyState } from '../../ui/EmptyState.tsx';
import { Icon } from '../../ui/Icon.tsx';
import { Menu } from '../../ui/Menu.tsx';
import type { MenuItem } from '../../ui/Menu.tsx';
import type { OpenVault } from '../../vault/open.ts';
import { addReminder, editReminder, markDone, markNotDone, remove, setMuted } from './changes.ts';
import { allReminders, canAdd, canChange, grouped } from './listing.ts';
import type { Listed } from './listing.ts';
import { t } from './strings.ts';
import styles from './reminders.module.css';

const ADD = '[data-add]';

/** Runs what a button in the list does, and finds a place for the focus when the button goes. */
export type Act = (id: string, work: () => Promise<boolean>) => void;

export function useAct(rootRef: RefObject<HTMLElement | null>): Act {
  const nextRef = useRef<string | null>(null);
  useEffect(() => {
    if (nextRef.current === null || document.activeElement !== document.body) return;
    // The row may have moved to a part of the list that is closed.
    for (const selector of [`[data-reminder="${nextRef.current}"] button`, ADD]) {
      rootRef.current?.querySelector<HTMLElement>(selector)?.focus();
      if (document.activeElement !== document.body) break;
    }
    nextRef.current = null;
  });
  const act = async (id: string, work: () => Promise<boolean>) => {
    nextRef.current = id;
    if (!(await work())) nextRef.current = null;
  };
  return (id, work) => void act(id, work);
}

function itemsFor(vault: OpenVault, listed: Listed, act: Act): MenuItem[] {
  const { page, reminder, state } = listed;
  const run = (work: () => Promise<boolean>) => () => act(keyOf(listed), work);
  const edit: MenuItem = {
    id: 'edit',
    label: t('edit'),
    icon: 'edit',
    onSelect: () => editReminder(vault, listed),
  };
  const notDone: MenuItem = {
    id: 'not-done',
    label: t('markNotDone'),
    icon: 'refresh',
    onSelect: run(() => markNotDone(vault, listed)),
  };
  const mute: MenuItem = {
    id: 'mute',
    label: state.muted ? t('unmute') : t('mute'),
    icon: state.muted ? 'reminder' : 'hide',
    onSelect: run(() => setMuted(vault, listed, !state.muted)),
  };
  const away: MenuItem = {
    id: 'remove',
    label: t('remove'),
    icon: 'trash',
    danger: true,
    onSelect: run(() => remove(vault, listed)),
  };
  return [
    edit,
    ...(state.doneThrough === null ? [] : [notDone]),
    mute,
    // One that follows a date would come back.
    ...(ruleOf(page, reminder) ? [] : [away]),
  ];
}

const keyOf = ({ id, page }: Listed): string => `${page.id}/${id}`;

function Row(p: { vault: OpenVault; listed: Listed; act: Act; onRecord: boolean }): VNode {
  const { act, listed, vault } = p;
  const { next, page, reminder, state, title, when } = listed;
  const mayChange = canChange(vault, page);
  const isDone = when === 'done';
  const date = next ?? state.doneThrough ?? reminder.due;
  return (
    <li class={styles.row} data-reminder={keyOf(listed)}>
      {mayChange && !isDone ? (
        <button
          type="button"
          class={styles.tick}
          aria-label={t('markDone', { title })}
          title={t('markDone', { title })}
          onClick={() => act(keyOf(listed), () => markDone(vault, listed))}
        >
          <Icon name="check" />
        </button>
      ) : (
        <span class={`${styles.mark} ${isDone ? styles.ticked : ''}`}>
          <Icon name={isDone ? 'check' : 'reminder'} />
        </span>
      )}
      <div class={styles.about}>
        <span class={styles.name}>
          <span class={styles.title}>{title}</span>
          {reminder.auto !== null && <Badge>{t('automatic')}</Badge>}
        </span>
        <span class={styles.facts}>
          {formatDate(date)}
          {!isDone && (
            <>
              {' · '}
              <span class={when === 'overdue' ? styles.late : styles.relative}>
                {formatRelative(date, vault.app.clock.now())}
              </span>
            </>
          )}
          {reminder.repeat !== 'NONE' && ` · ${t(`repeat${reminder.repeat}`)}`}
        </span>
        {!p.onRecord && (
          <span class={styles.facts}>
            <Link href={`/p/${page.id}`}>{page.title}</Link>
          </span>
        )}
        {reminder.notes && <span class={styles.notes}>{reminder.notes}</span>}
      </div>
      {mayChange && (
        <Menu
          label={t('actions', { title })}
          icon="more"
          iconOnly
          items={itemsFor(vault, listed, act)}
        />
      )}
    </li>
  );
}

export function Rows(p: {
  vault: OpenVault;
  items: readonly Listed[];
  act: Act;
  /** On the record itself, which then needs no link. */
  onRecord?: boolean;
}): VNode {
  return (
    <ul class={p.onRecord ? styles.rows : `${styles.rows} ${styles.framed}`}>
      {p.items.map((listed) => (
        <Row
          key={keyOf(listed)}
          vault={p.vault}
          listed={listed}
          act={p.act}
          onRecord={p.onRecord ?? false}
        />
      ))}
    </ul>
  );
}

/** What nobody has to look at, out of the way. */
export function Folded(p: { label: string; children: ComponentChildren }): VNode {
  return (
    <details class={styles.folded}>
      <summary>{p.label}</summary>
      {p.children}
    </details>
  );
}

function Group(p: { title: string; children: ComponentChildren }): VNode {
  const id = useId();
  return (
    <section class={styles.group} aria-labelledby={id}>
      <h2 id={id}>{p.title}</h2>
      {p.children}
    </section>
  );
}

export function AddButton(p: { vault: OpenVault; variant?: 'primary' }): VNode {
  return (
    <Button
      data-add
      icon="add"
      {...(p.variant && { variant: p.variant })}
      onClick={() => void addReminder(p.vault, null)}
    >
      {t('add')}
    </Button>
  );
}

/** Every reminder this person can see, by when it is due. */
export function AllReminders(p: { vault: OpenVault; act: Act }): VNode {
  const { act, vault } = p;
  const { done, muted, open } = grouped(allReminders(vault));
  if (open.length + done.length + muted.length === 0) {
    return (
      <EmptyState icon="reminder" title={t('empty')}>
        <p>{canAdd(vault) ? t('emptyHelp') : t('emptyReadOnly')}</p>
      </EmptyState>
    );
  }
  return (
    <div class={styles.groups}>
      {open.length === 0 && <p class={styles.muted}>{t('noneOpen')}</p>}
      {open.map(({ when, items }) => (
        <Group key={when} title={t(when)}>
          <Rows vault={vault} items={items} act={act} />
        </Group>
      ))}
      {done.length > 0 && (
        <Folded label={t('done', { n: done.length })}>
          <Rows vault={vault} items={done} act={act} />
        </Folded>
      )}
      {muted.length > 0 && (
        <Folded label={t('muted', { n: muted.length })}>
          <Rows vault={vault} items={muted} act={act} />
        </Folded>
      )}
    </div>
  );
}

export default function RemindersTab(p: { vault: OpenVault }): VNode {
  const rootRef = useRef<HTMLDivElement>(null);
  const act = useAct(rootRef);
  return (
    <div ref={rootRef} class={styles.screen}>
      {canAdd(p.vault) && (
        <div>
          <AddButton vault={p.vault} />
        </div>
      )}
      <AllReminders vault={p.vault} act={act} />
    </div>
  );
}
