import { categoryOf, pageType } from '@deedbox/registry';
import type { Category } from '@deedbox/registry';
import type { VNode } from 'preact';
import { useEffect, useState } from 'preact/hooks';
import { useApp } from '../../app.ts';
import { registryLabel } from '../../i18n/messages.ts';
import { attempt } from '../../shell/attempt.ts';
import { Link, navigate } from '../../shell/router.ts';
import { Badge } from '../../ui/Badge.tsx';
import { Button, buttonClass } from '../../ui/Button.tsx';
import { EmptyState } from '../../ui/EmptyState.tsx';
import { Icon, iconName } from '../../ui/Icon.tsx';
import { SortableList } from '../../ui/SortableList.tsx';
import type { Page } from '../../vault/model.ts';
import type { OpenVault } from '../../vault/open.ts';
import { reorderPages } from '../../vault/ops/pages.ts';
import { inOrder } from '../../vault/order.ts';
import { prefsOf } from '../../vault/privateStore.ts';
import { newRecord } from './actions.ts';
import { highlights } from './details.ts';
import { groupPages, rearranged } from './list.ts';
import type { Group } from './list.ts';
import { categoryById, categoryName, titleOf } from './names.ts';
import { canReorder, openCategories } from './rights.ts';
import { t } from './strings.ts';
import styles from './records.module.css';

type View = 'tiles' | 'list';

/** Kept with the person, so it is the same on their other devices. */
function useView(): [View, (view: View) => void] {
  const prefs = prefsOf(useApp());
  const stored = prefs.value.value?.ui?.['category.view']?.v;
  const set = (view: View) =>
    void attempt(() => prefs.edit((e) => e.set(['ui', 'category.view'], view)));
  return [stored === 'list' ? 'list' : 'tiles', set];
}

function ViewSwitch(p: { view: View; onChange: (view: View) => void }): VNode {
  const choices = { tiles: t('tilesView'), list: t('listView') };
  return (
    <div role="group" aria-label={t('view')} class={styles.switch}>
      {(['tiles', 'list'] as const).map((view) => (
        <button
          key={view}
          type="button"
          aria-pressed={p.view === view}
          onClick={() => p.onChange(view)}
        >
          {choices[view]}
        </button>
      ))}
    </div>
  );
}

function PageLink(p: { vault: OpenVault; page: Page }): VNode {
  const { page, vault } = p;
  const files = [...vault.model.files.value.values()].filter(({ pageId }) => pageId === page.id);
  const facts = highlights(page);
  return (
    <Link href={`/p/${page.id}`} class={styles.tile}>
      <span class={styles.tileTitle}>{titleOf(page)}</span>
      {facts.map((fact, i) => (
        <span key={i} class={styles.fact}>
          {fact}
        </span>
      ))}
      {files.length > 0 && (
        <span class={styles.count}>
          <Icon name="file" />
          {t('documents', { n: files.length })}
        </span>
      )}
    </Link>
  );
}

function Pages(p: { vault: OpenVault; pages: Page[]; view: View }): VNode {
  return (
    <ul class={p.view === 'list' ? styles.rows : styles.tiles}>
      {p.pages.map((page) => (
        <li key={page.id}>
          <PageLink vault={p.vault} page={page} />
        </li>
      ))}
    </ul>
  );
}

function GroupSection(p: {
  vault: OpenVault;
  group: Group;
  view: View;
  /** Set while the person arranges the records. */
  onReorder: ((ids: string[]) => void) | null;
}): VNode {
  const { group, onReorder } = p;
  const items = group.pages.map((page) => ({ id: page.id, label: titleOf(page) }));
  return (
    <section class={styles.group}>
      <h2>
        {group.label}
        <Badge>{group.pages.length}</Badge>
      </h2>
      {onReorder ? (
        <SortableList
          label={t('reorderIn', { group: group.label })}
          items={items}
          onReorder={onReorder}
        >
          {(item) => item.label}
        </SortableList>
      ) : (
        <Pages vault={p.vault} pages={group.pages} view={p.view} />
      )}
    </section>
  );
}

function CategoryPages(p: {
  vault: OpenVault;
  category: Category;
  /** A type from the address, to make a record of right away. */
  wanted: string | null;
}): VNode {
  const { category, vault, wanted } = p;
  const [view, setView] = useView();
  const [arranging, setArranging] = useState(false);
  const own = [...vault.model.pages.value.values()].filter((page) => page.category === category.id);
  const sorted = inOrder(own, vault.model.vault.value?.order);
  const active = sorted.filter((page) => page.doc.archived.v !== true);
  const archived = sorted.filter((page) => page.doc.archived.v === true);
  const groups = groupPages(category, active);
  const mayCreate = openCategories(vault, [category.id]).length > 0;
  const mayArrange = canReorder(vault) && groups.some(({ pages }) => pages.length > 1);
  const isArranging = arranging && mayArrange;
  const isWanted =
    mayCreate && wanted !== null && pageType(wanted) && categoryOf(wanted) === category;

  useEffect(() => {
    if (!isWanted) return;
    // Back and a reload lead to the category, not to the dialog once more.
    navigate(`/c/${category.id}`, { replace: true });
    void newRecord(vault, category.id, wanted);
  }, [isWanted, vault, category, wanted]);

  const reorder = (part: string[]) => {
    const all = rearranged(
      sorted.map(({ id }) => id),
      part,
    );
    void attempt(() => reorderPages(vault, category.id, all));
  };
  const create = mayCreate && (
    <div class={styles.buttons}>
      {category.id === 'contacts' && (
        <Link href="/contacts/import" class={buttonClass()}>
          <Icon name="upload" />
          {t('importContacts')}
        </Link>
      )}
      <Button variant="primary" icon="add" onClick={() => void newRecord(vault, category.id)}>
        {t('newRecord')}
      </Button>
    </div>
  );

  return (
    <div class={styles.screen}>
      <header class={styles.header}>
        <div class={styles.heading}>
          <h1>{categoryName(category.id)}</h1>
          <p class={styles.intro}>{registryLabel(category.intro)}</p>
        </div>
        {active.length > 0 && create}
      </header>
      {active.length > 0 ? (
        <div class={styles.toolbar}>
          {!isArranging && <ViewSwitch view={view} onChange={setView} />}
          {mayArrange && (
            <Button
              variant="quiet"
              icon={isArranging ? 'check' : 'drag'}
              onClick={() => setArranging(!isArranging)}
            >
              {isArranging ? t('done') : t('reorder')}
            </Button>
          )}
        </div>
      ) : (
        <EmptyState icon={iconName(category.icon)} title={t('categoryEmpty')} action={create}>
          <p>
            {vault.role === 'partial' && !mayCreate
              ? t('categoryNothingShared')
              : t('categoryEmptyHelp')}
          </p>
        </EmptyState>
      )}
      {groups.map((group) => (
        <GroupSection
          key={group.id}
          vault={vault}
          group={group}
          view={view}
          onReorder={isArranging ? reorder : null}
        />
      ))}
      {archived.length > 0 && (
        <details class={styles.archived}>
          <summary>{t('archivedCount', { n: archived.length })}</summary>
          <Pages vault={vault} pages={archived} view={view} />
        </details>
      )}
    </div>
  );
}

export default function CategoryScreen(p: {
  params: Record<string, string>;
  query: URLSearchParams;
}): VNode {
  const vault = useApp().vault.value;
  const category = categoryById(p.params['category'] ?? '');
  if (!vault || !category) {
    return (
      <>
        <h1>{t('unknownCategory')}</h1>
        <EmptyState icon="search" />
      </>
    );
  }
  // The key drops what belongs to the other category, such as a half-made order.
  return (
    <CategoryPages
      key={category.id}
      vault={vault}
      category={category}
      wanted={p.query.get('new')}
    />
  );
}
