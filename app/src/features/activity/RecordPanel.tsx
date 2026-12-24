import type { VNode } from 'preact';
import { useEffect } from 'preact/hooks';
import { householdHistory } from '../../activity/household.ts';
import type { SlotProps } from '../../feature.ts';
import { Link } from '../../shell/router.ts';
import { Spinner } from '../../ui/Spinner.tsx';
import { EntryRow } from './EntryRow.tsx';
import { Failed } from './Failed.tsx';
import { isAbout } from './list.ts';
import { t } from './strings.ts';
import styles from './activity.module.css';

const SHOWN = 5;

export default function RecordPanel({ vault, page }: SlotProps['page.section']): VNode {
  const history = householdHistory(vault);
  useEffect(() => history.follow(), [history]);
  const entries = history.entries.value?.filter((entry) => isAbout(entry, page.id, vault));
  if (!entries) {
    return history.error.value === null ? (
      <Spinner label={t('loading')} />
    ) : (
      <Failed history={history} />
    );
  }
  const isMore = entries.length > SHOWN || history.before.value !== null;
  return (
    <div class={styles.panel}>
      <Failed history={history} />
      {entries.length === 0 && <p class={styles.muted}>{t('emptyRecord')}</p>}
      {entries.length > 0 && (
        <ul class={styles.list}>
          {entries.slice(0, SHOWN).map((entry) => (
            <EntryRow key={entry.id} vault={vault} entry={entry} here={page.id} />
          ))}
        </ul>
      )}
      {isMore && (
        <p>
          <Link href={`/activity?page=${encodeURIComponent(page.id)}`}>{t('all')}</Link>
        </p>
      )}
    </div>
  );
}
