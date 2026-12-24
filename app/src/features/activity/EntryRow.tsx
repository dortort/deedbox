import type { VNode } from 'preact';
import { useId, useState } from 'preact/hooks';
import type { Entry } from '../../activity/merge.ts';
import { actionsFor } from '../../features.ts';
import { fieldLabel } from '../../forms/values.ts';
import { formatDate, formatInstant } from '../../i18n/format.ts';
import { Link } from '../../shell/router.ts';
import { live } from '../../sync/registers.ts';
import { Avatar } from '../../ui/Avatar.tsx';
import { Badge } from '../../ui/Badge.tsx';
import { Button, buttonClass } from '../../ui/Button.tsx';
import { Icon } from '../../ui/Icon.tsx';
import type { ActivityEvent } from '../../vault/formats.ts';
import type { Page } from '../../vault/model.ts';
import type { OpenVault } from '../../vault/open.ts';
import { subjectName } from './activity.ts';
import { actorName, describeEvent } from './list.ts';
import { t } from './strings.ts';
import styles from './activity.module.css';

function addressOf({ file, page }: ActivityEvent, { model }: OpenVault): string | null {
  if (file !== undefined && model.files.value.has(file)) return `/f/${file}`;
  return page !== undefined && model.pages.value.has(page) ? `/p/${page}` : null;
}

function texts(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((one) => typeof one === 'string') : [];
}

function PageLink(p: { vault: OpenVault; page: Page }): VNode {
  const { id } = p.page;
  return <Link href={`/p/${id}`}>{subjectName({ page: id } as ActivityEvent, p.vault)}</Link>;
}

function Part(p: { label: string; children: VNode[] }): VNode | null {
  if (p.children.length === 0) return null;
  return (
    <div>
      <dt>{p.label}</dt>
      {p.children}
    </div>
  );
}

/** What filing a document has made and filled in, as far as it is still there. */
function Outcome(p: { vault: OpenVault; outcome: ActivityEvent }): VNode {
  const { outcome, vault } = p;
  const { created = [], data } = outcome;
  const pages = vault.model.pages.value;
  const page = pages.get(outcome.page ?? '');
  if (!page) return <p>{t('recordGone')}</p>;

  const isNew = ({ recordId }: Page) => created.includes(recordId);
  const others = [...pages.values()].filter((other) => other !== page && isNew(other));
  const connected = texts(data?.['connections']).flatMap((id) => pages.get(id) ?? []);
  const known = live(page.doc.reminders);
  const reminders = texts(data?.['reminders']).flatMap((id) => {
    const reminder = known[id]?.v;
    return reminder ? [{ id, title: reminder.title, date: formatDate(reminder.due) }] : [];
  });
  const fields = texts(data?.['fields']).map((key) => fieldLabel(key, page.type));
  const links = (some: Page[]) =>
    some.map((one) => (
      <dd key={one.id}>
        <PageLink vault={vault} page={one} />
      </dd>
    ));
  return (
    <dl class={styles.outcome}>
      <Part label={isNew(page) ? t('newRecord') : t('filedIn')}>{links([page])}</Part>
      <Part label={t('alsoNew')}>{links(others)}</Part>
      <Part label={t('filledIn')}>
        {fields.length > 0 ? [<dd key="fields">{fields.join(', ')}</dd>] : []}
      </Part>
      <Part label={t('reminders')}>
        {reminders.map(({ id, title, date }) => (
          <dd key={id}>{t('reminderOn', { title, date })}</dd>
        ))}
      </Part>
      <Part label={t('connectedTo')}>{links(connected)}</Part>
    </dl>
  );
}

function SeeChanges(p: { vault: OpenVault; event: ActivityEvent }): VNode | null {
  const { event, vault } = p;
  const page = vault.model.pages.value.get(event.page ?? '');
  if (event.type !== 'outside.change' || event.file !== undefined || !page) return null;
  // The version before the change is the newest one that the record's own history offers.
  const history = actionsFor('page', { vault, page }).find(({ id }) => id === 'history');
  if (!history) return null;
  return (
    <Button variant="quiet" onClick={() => void history.run({ vault, page })}>
      {t('seeChanges')}
    </Button>
  );
}

export function EntryRow(p: {
  vault: OpenVault;
  entry: Entry;
  /** The record whose screen this is on, which needs no link to itself. */
  here?: string;
}): VNode {
  const { entry, vault } = p;
  const { event, n, outcome } = entry;
  const [isOpen, setOpen] = useState(false);
  const id = useId();
  const name = actorName(vault, event.by);
  const address = addressOf(event, vault);
  const isSuggested = event.type === 'inbox.accept' && event.data?.['tier'] != null;
  return (
    <li class={styles.entry} data-entry tabIndex={-1}>
      <Avatar name={event.by === vault.me ? myName(vault) : name} />
      <div class={styles.text}>
        <p>
          <strong>{name}</strong> {describeEvent(event, vault)}
        </p>
        <div class={styles.facts}>
          <time dateTime={event.t}>{formatInstant(event.t)}</time>
          {n > 1 && <span>{t(event.type === 'view' ? 'times' : 'changes', { n })}</span>}
          {isSuggested && <Badge tone="accent">{t('pipeline')}</Badge>}
        </div>
        {outcome && (
          <Button
            variant="quiet"
            icon={isOpen ? 'chevron-down' : 'chevron-right'}
            aria-expanded={isOpen}
            aria-controls={isOpen ? id : undefined}
            onClick={() => setOpen(!isOpen)}
          >
            {t('outcome')}
          </Button>
        )}
        {outcome && isOpen && (
          <div id={id}>
            <Outcome vault={vault} outcome={outcome} />
          </div>
        )}
        <SeeChanges vault={vault} event={event} />
      </div>
      {address !== null && address !== `/p/${p.here}` && (
        <Link
          href={address}
          class={`${buttonClass('quiet')} ${styles.open}`}
          aria-label={t('open', { what: subjectName(event, vault) })}
        >
          <Icon name="chevron-right" />
        </Link>
      )}
    </li>
  );
}

/** For the initials, which “You” has not got. */
function myName({ app, me }: OpenVault): string {
  const session = app.auth.state.value;
  return session.status === 'signed-out' ? me : session.account.name;
}
