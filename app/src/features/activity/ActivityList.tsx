import type { VNode } from 'preact';
import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';
import type { History } from '../../activity/history.ts';
import { householdHistory } from '../../activity/household.ts';
import type { Entry } from '../../activity/merge.ts';
import { viewHistory } from '../../activity/views.ts';
import { registryLabel } from '../../i18n/messages.ts';
import { attempt } from '../../shell/attempt.ts';
import { confirm } from '../../shell/dialogs.tsx';
import { navigate, route } from '../../shell/router.ts';
import { toast } from '../../shell/toasts.tsx';
import { Button } from '../../ui/Button.tsx';
import { Combobox } from '../../ui/Combobox.tsx';
import { EmptyState } from '../../ui/EmptyState.tsx';
import { Select } from '../../ui/Select.tsx';
import { Spinner } from '../../ui/Spinner.tsx';
import type { OpenVault } from '../../vault/open.ts';
import { EntryRow } from './EntryRow.tsx';
import { Failed } from './Failed.tsx';
import {
  actorName,
  addressWith,
  applyFilters,
  filtersIn,
  KIND_IDS,
  kindName,
  kindOf,
} from './list.ts';
import type { Filters } from './list.ts';
import { t } from './strings.ts';
import styles from './activity.module.css';

const STEP = 40;

const byLabel = (a: { label: string }, b: { label: string }) => a.label.localeCompare(b.label);
const setFilters = (change: Partial<Filters>) => navigate(addressWith(change), { replace: true });

function Toolbar(p: { vault: OpenVault; filters: Filters; entries: readonly Entry[] }): VNode {
  const { entries, filters, vault } = p;
  const isOpened = filters.kind === 'opened';
  const people = new Set(entries.map(({ event }) => event.by));
  if (filters.by) people.add(filters.by);
  const kinds = new Set(entries.map(({ event }) => kindOf(event)));
  const pages = [...vault.model.pages.value.values()].map(({ id, title, type }) => ({
    value: id,
    label: title,
    ...(type && { hint: registryLabel(type.label) }),
  }));
  return (
    <div class={styles.toolbar} role="search" aria-label={t('filters')}>
      <Select
        label={t('kind')}
        value={filters.kind}
        options={[
          { value: '', label: t('anyKind') },
          ...KIND_IDS.filter((id) => isOpened || kinds.has(id) || id === filters.kind).map(
            (id) => ({ value: id, label: kindName(id) }),
          ),
          { value: 'opened', label: t('kindOpened') },
        ]}
        onChange={(kind) => setFilters({ kind: kind as Filters['kind'] })}
      />
      {!isOpened && (
        <Select
          label={t('person')}
          value={filters.by}
          options={[
            { value: '', label: t('everyone') },
            ...Array.from(people, (id) => ({ value: id, label: actorName(vault, id) })).toSorted(
              byLabel,
            ),
          ]}
          onChange={(by) => setFilters({ by })}
        />
      )}
      <Combobox
        label={t('record')}
        value={filters.page}
        options={[{ value: '', label: t('anyRecord') }, ...pages.toSorted(byLabel)]}
        onChange={(page) => setFilters({ page: page ?? '' })}
      />
    </div>
  );
}

function Nothing(p: { history: History; isFiltered: boolean; isOpened: boolean }): VNode {
  const { history, isFiltered, isOpened } = p;
  if (isFiltered) {
    return (
      <EmptyState
        icon="search"
        title={t('noMatch')}
        action={
          <Button onClick={() => setFilters({ by: '', kind: '', page: '' })}>
            {t('clearFilters')}
          </Button>
        }
      >
        {history.before.value !== null && <p>{t('noMatchEarlier')}</p>}
      </EmptyState>
    );
  }
  return (
    <EmptyState icon="activity" title={isOpened ? t('emptyOpened') : t('empty')}>
      <p>{isOpened ? t('emptyOpenedHelp') : t('emptyHelp')}</p>
    </EmptyState>
  );
}

function Entries(p: { vault: OpenVault; history: History; filters: Filters }): VNode {
  const { filters, history, vault } = p;
  const [limit, setLimit] = useState(STEP);
  const [busy, setBusy] = useState(false);
  /** The row to go to once the button that was pressed has gone. */
  const nextRef = useRef<number | null>(null);
  const listRef = useRef<HTMLUListElement>(null);
  useEffect(() => history.follow(), [history]);
  useLayoutEffect(() => {
    if (nextRef.current === null || busy) return;
    if (document.activeElement === document.body) {
      listRef.current?.querySelectorAll<HTMLElement>('[data-entry]')[nextRef.current]?.focus();
    }
    nextRef.current = null;
  });

  const all = history.entries.value;
  if (!all) {
    if (history.error.value !== null) return <Failed history={history} />;
    return <Spinner label={t('loading')} />;
  }
  const found = applyFilters(all, filters, vault);
  const earlier = async () => {
    nextRef.current = Math.min(limit, found.length);
    if (found.length < limit + STEP && history.before.value !== null) {
      setBusy(true);
      await history.more();
      setBusy(false);
    }
    setLimit(limit + STEP);
  };
  const isOpened = filters.kind === 'opened';
  const isFiltered = Boolean(filters.page || (!isOpened && (filters.by || filters.kind)));
  return (
    <>
      <Failed history={history} />
      {found.length === 0 ? (
        <Nothing history={history} isFiltered={isFiltered} isOpened={isOpened} />
      ) : (
        <ul ref={listRef} class={styles.list}>
          {found.slice(0, limit).map((entry) => (
            <EntryRow key={entry.id} vault={vault} entry={entry} />
          ))}
        </ul>
      )}
      {(found.length > limit || history.before.value !== null) && (
        <div>
          <Button busy={busy} onClick={() => void earlier()}>
            {t('earlier')}
          </Button>
        </div>
      )}
    </>
  );
}

function Private(p: { vault: OpenVault }): VNode {
  const clear = async () => {
    const isSure = await confirm({
      title: t('clearTitle'),
      body: t('clearBody'),
      confirm: t('clearConfirm'),
      danger: true,
    });
    if (!isSure) return;
    if (await attempt(() => viewHistory(p.vault).clear(), t('clearFailed'))) toast(t('cleared'));
  };
  return (
    <div class={styles.private}>
      <p>{t('privateHelp')}</p>
      <Button icon="trash" onClick={() => void clear()}>
        {t('clear')}
      </Button>
    </div>
  );
}

/** Shown by the tab of Home and by the Activity screen. */
export default function ActivityList(p: { vault: OpenVault }): VNode {
  const { vault } = p;
  const filters = filtersIn(route.value.query);
  const isOpened = filters.kind === 'opened';
  const history = isOpened ? viewHistory(vault) : householdHistory(vault);
  return (
    <div class={styles.panel}>
      <Toolbar vault={vault} filters={filters} entries={history.entries.value ?? []} />
      {isOpened && <Private vault={vault} />}
      <Entries
        key={`${filters.kind}/${filters.by}/${filters.page}`}
        vault={vault}
        history={history}
        filters={filters}
      />
    </div>
  );
}
