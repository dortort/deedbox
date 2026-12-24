import { signal } from '@preact/signals';
import type { VNode } from 'preact';
import { useApp } from '../../app.ts';
import { actionsFor, panelsFor } from '../../features.ts';
import { FieldValueView } from '../../forms/FieldValueView.tsx';
import { attempt } from '../../shell/attempt.ts';
import { Lazy } from '../../shell/Lazy.tsx';
import { Link } from '../../shell/router.ts';
import type { Overruled } from '../../sync/docs.ts';
import { Badge } from '../../ui/Badge.tsx';
import { Banner } from '../../ui/Banner.tsx';
import { Button } from '../../ui/Button.tsx';
import { Card } from '../../ui/Card.tsx';
import { EmptyState } from '../../ui/EmptyState.tsx';
import { Icon, iconName } from '../../ui/Icon.tsx';
import { IconButton } from '../../ui/IconButton.tsx';
import { Menu } from '../../ui/Menu.tsx';
import { isValuePath, readPast, restoreValues } from '../../vault/history.ts';
import type { PastValue, ValuePath } from '../../vault/history.ts';
import type { Page } from '../../vault/model.ts';
import type { OpenVault } from '../../vault/open.ts';
import { rename, setArchived } from './actions.ts';
import { shownAs } from './details.ts';
import { categoryById, categoryName, memberName, titleOf, typeName, valueName } from './names.ts';
import { canEdit } from './rights.ts';
import { t } from './strings.ts';
import styles from './records.module.css';

/** Notices this person has closed, by the stamp of their own edit. */
const closed = signal<ReadonlySet<string>>(new Set());

function SaveState(p: { vault: OpenVault; page: Page }): VNode {
  const { page, vault } = p;
  const state = vault.docs.state(page.recordId).value;
  // Without a connection nothing can be changed, but what was changed before still waits here.
  if (!canEdit(vault, page) && state === 'saved') {
    return (
      <Badge>
        <Icon name="lock" /> {t('readOnly')}
      </Badge>
    );
  }
  return (
    <span role="status" class={styles.state}>
      <Icon name={state === 'saved' ? 'check' : 'refresh'} />
      {t(state)}
    </span>
  );
}

function LostEdit(p: {
  vault: OpenVault;
  page: Page;
  path: ValuePath;
  lost: Overruled;
  onDismiss: () => void;
}): VNode {
  const { lost, page, path, vault } = p;
  const mine = { path, register: lost.mine };
  const read = readPast(page, mine);
  return (
    <Banner
      tone="warn"
      onDismiss={p.onDismiss}
      action={
        canEdit(vault, page) && (
          <Button
            variant="secondary"
            onClick={() => void attempt(() => restoreValues(vault, page.id, [mine]))}
          >
            {t('restoreMine')}
          </Button>
        )
      }
    >
      <p>
        {t('overruled', { name: memberName(vault, lost.theirs.by), what: valueName(path, page) })}
      </p>
      {read.state === 'value' && (
        <div class={styles.mine}>
          <span>{t('mine')}</span>
          <PastText of={mine} page={page} value={read.v} />
        </div>
      )}
      {read.state === 'empty' && <p>{t('mine') + t('removed')}</p>}
    </Banner>
  );
}

export function PastText(p: {
  of: PastValue;
  page: Page;
  value: Parameters<typeof shownAs>[1];
}): VNode {
  const [def, value] = shownAs(p.of, p.value, p.page);
  return <FieldValueView def={def} value={value} />;
}

function LostEdits(p: { vault: OpenVault; page: Page }): VNode {
  const { page, vault } = p;
  const shown = vault.docs.overruled.value.flatMap((lost) => {
    const id = [lost.fileId, ...lost.path, lost.mine.t].join('\0');
    const { path } = lost;
    const isHere = lost.fileId === page.recordId && !closed.value.has(id);
    return isHere && isValuePath(path) ? [{ id, lost, path }] : [];
  });
  return (
    <>
      {shown.map(({ id, lost, path }) => (
        <LostEdit
          key={id}
          vault={vault}
          page={page}
          path={path}
          lost={lost}
          onDismiss={() => (closed.value = new Set([...closed.value, id]))}
        />
      ))}
    </>
  );
}

function Header(p: { vault: OpenVault; page: Page }): VNode {
  const { page, vault } = p;
  const target = { vault, page };
  const category = categoryById(page.category);
  const mayEdit = canEdit(vault, page);
  const items = actionsFor('page', target).map((action) => ({
    id: action.id,
    label: action.title(),
    icon: action.icon,
    danger: action.danger ?? false,
    onSelect: () => action.run(target),
  }));
  return (
    <header class={styles.recordHeader}>
      <Link href={`/c/${page.category}`} class={styles.crumb}>
        <Icon name={iconName(category?.icon ?? '')} />
        {categoryName(page.category)}
      </Link>
      <div class={styles.titleRow}>
        <h1>{titleOf(page)}</h1>
        {mayEdit && (
          <IconButton icon="edit" label={t('rename')} onClick={() => void rename(target)} />
        )}
        {items.length > 0 && (
          <div class={styles.menu}>
            <Menu label={t('actions')} icon="more" iconOnly variant="secondary" items={items} />
          </div>
        )}
      </div>
      <div class={styles.meta}>
        <Badge tone="accent">{typeName(page.doc.type.v ?? '')}</Badge>
        <SaveState vault={vault} page={page} />
      </div>
    </header>
  );
}

function Record(p: { vault: OpenVault; page: Page }): VNode {
  const { page, vault } = p;
  const target = { vault, page };
  return (
    <div class={styles.screen}>
      <Header {...target} />
      {page.doc.archived.v === true && (
        <Banner
          action={
            canEdit(vault, page) && (
              <Button onClick={() => void setArchived(target, false)}>{t('restore')}</Button>
            )
          }
        >
          {t('archivedNotice')}
        </Banner>
      )}
      <LostEdits {...target} />
      {panelsFor('page.section', target).map((panel) => (
        <Card key={panel.id} title={panel.title()}>
          <Lazy load={panel.load} props={target} />
        </Card>
      ))}
    </div>
  );
}

export default function RecordScreen(p: { params: Record<string, string> }): VNode {
  const vault = useApp().vault.value;
  const page = vault?.model.pages.value.get(p.params['pageId'] ?? '');
  if (!vault || !page) {
    return (
      <>
        <h1>{t('notHere')}</h1>
        <EmptyState icon="search">
          <p>{t('notHereHelp')}</p>
        </EmptyState>
      </>
    );
  }
  // The key keeps what is typed into one record out of the next one.
  return <Record key={page.id} vault={vault} page={page} />;
}
