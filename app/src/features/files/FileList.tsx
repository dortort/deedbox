import type { VNode } from 'preact';
import { useId, useRef, useState } from 'preact/hooks';
import { openDialog } from '../../shell/dialogs.tsx';
import { Link } from '../../shell/router.ts';
import { toast } from '../../shell/toasts.tsx';
import { Button, buttonClass } from '../../ui/Button.tsx';
import { Checkbox } from '../../ui/Checkbox.tsx';
import { EmptyState } from '../../ui/EmptyState.tsx';
import { Icon } from '../../ui/Icon.tsx';
import { Select } from '../../ui/Select.tsx';
import { TextInput } from '../../ui/TextInput.tsx';
import type { OpenVault } from '../../vault/open.ts';
import { prefsOf } from '../../vault/privateStore.ts';
import { openPages } from '../../vault/rights.ts';
import { trashFiles } from './changes.tsx';
import { FileMenu, FileName } from './FileRow.tsx';
import { chosenFilters, clearFilters, filters } from './filters.ts';
import type { Filters } from './filters.ts';
import { applyFilters, filterOptions, listFiles } from './list.ts';
import type { ListedFile } from './list.ts';
import { mayTrash } from './places.ts';
import { t } from './strings.ts';
import styles from './files.module.css';

const STEP = 60;

type View = 'list' | 'cards';

/** All files the person can see. The Files screen and the Files tab of Home both show it. */
export default function FileList(p: { vault: OpenVault }): VNode {
  const { vault } = p;
  const [limit, setLimit] = useState(STEP);
  const [ticked, setTicked] = useState<ReadonlySet<string>>(new Set());
  const barRef = useRef<HTMLDivElement>(null);
  const prefs = prefsOf(vault.app);
  const view: View = prefs.value.value?.ui?.['files.view']?.v === 'cards' ? 'cards' : 'list';

  const all = listFiles(vault);
  const found = applyFilters(all, filters.value);
  const chosen = found.filter(({ id }) => ticked.has(id));

  if (all.length === 0) {
    const mayAdd = vault.role !== 'partial' || openPages(vault).length > 0;
    return (
      <EmptyState
        icon="file"
        title={t('noFiles')}
        action={
          mayAdd && (
            <Link href="/add" class={buttonClass('primary')}>
              <Icon name="add" />
              {t('add')}
            </Link>
          )
        }
      >
        <p>{mayAdd ? t('noFilesHelp') : t('noFilesShared')}</p>
      </EmptyState>
    );
  }

  const tick = (ids: readonly string[], isTicked: boolean) => {
    const next = new Set(ticked);
    for (const id of ids) {
      if (isTicked) next.add(id);
      else next.delete(id);
    }
    setTicked(next);
  };
  const clear = () => {
    // The button for it goes with the selection.
    barRef.current?.querySelector('input')?.focus();
    setTicked(new Set());
  };
  const setView = (next: View) => {
    prefs.edit((e) => e.set(['ui', 'files.view'], next)).catch(console.warn);
  };

  return (
    <div class={styles.screen}>
      <Toolbar vault={vault} files={all} view={view} onView={setView} />
      <div ref={barRef} class={styles.bar}>
        <Checkbox
          label={chosen.length > 0 ? t('selected', { n: chosen.length }) : t('selectAll')}
          checked={chosen.length > 0 && chosen.length === found.length}
          indeterminate={chosen.length > 0 && chosen.length < found.length}
          disabled={found.length === 0}
          onChange={(isTicked) =>
            tick(
              found.map(({ id }) => id),
              isTicked,
            )
          }
        />
        {chosen.length > 0 ? (
          <Bulk vault={vault} files={chosen} onDone={clear} />
        ) : (
          <span class={styles.muted} role="status">
            {t('fileCount', { n: found.length })}
          </span>
        )}
      </div>
      {found.length === 0 ? (
        <EmptyState
          icon="search"
          title={t('noMatch')}
          action={<Button onClick={clearFilters}>{t('clearFilters')}</Button>}
        >
          <p>{t('noMatchHelp')}</p>
        </EmptyState>
      ) : (
        <ul class={view === 'cards' ? styles.cards : `${styles.rows} ${styles.list}`}>
          {found.slice(0, limit).map((listed) => (
            <Listed
              key={listed.id}
              vault={vault}
              listed={listed}
              isTicked={ticked.has(listed.id)}
              onTick={(isTicked) => tick([listed.id], isTicked)}
            />
          ))}
        </ul>
      )}
      {found.length > limit && (
        <Button onClick={() => setLimit(limit + STEP)}>
          {t('showMore', { n: Math.min(STEP, found.length - limit) })}
        </Button>
      )}
    </div>
  );
}

function Listed(p: {
  vault: OpenVault;
  listed: ListedFile;
  isTicked: boolean;
  onTick: (isTicked: boolean) => void;
}): VNode {
  const { vault, listed, isTicked, onTick } = p;
  const { file, name, place, summary } = listed;
  return (
    <li class={`${styles.row} ${isTicked ? styles.ticked : ''}`}>
      <label class={styles.tick}>
        <input
          type="checkbox"
          checked={isTicked}
          aria-label={t('select', { name })}
          onChange={(event) => onTick(event.currentTarget.checked)}
        />
      </label>
      <FileName file={file}>
        <span class={styles.facts}>{place}</span>
        {summary && <span class={styles.summary}>{summary}</span>}
      </FileName>
      <FileMenu vault={vault} file={file} page={null} />
    </li>
  );
}

function Toolbar(p: {
  vault: OpenVault;
  files: ListedFile[];
  view: View;
  onView: (view: View) => void;
}): VNode {
  const { vault, files, view, onView } = p;
  const id = useId();
  const f = filters.value;
  const n = chosenFilters(f);
  const [isOpen, setOpen] = useState(n > 0);
  const options = filterOptions(vault, files, f);
  const set = (patch: Partial<Filters>) => {
    filters.value = { ...f, ...patch };
  };
  const select = (
    key: 'category' | 'type' | 'uploader' | 'status',
    label: string,
    any: string,
    choices: { value: string; label: string }[],
  ) => (
    <Select
      label={label}
      value={f[key]}
      options={[{ value: '', label: any }, ...choices]}
      onChange={(value) => set({ [key]: value })}
    />
  );
  const statuses = [
    { value: 'inbox', label: t('inbox') },
    { value: 'filed', label: t('filed') },
  ];
  return (
    <div class={styles.toolbar} role="search">
      <div class={styles.find}>
        <TextInput
          type="search"
          label={t('search')}
          value={f.text}
          onChange={(text) => set({ text })}
        />
        <Select
          label={t('sort')}
          required
          value={f.sort}
          options={[
            { value: 'newest', label: t('sortNewest') },
            { value: 'oldest', label: t('sortOldest') },
            { value: 'name', label: t('sortName') },
            { value: 'largest', label: t('sortLargest') },
          ]}
          onChange={(sort) => set({ sort: sort as Filters['sort'] })}
        />
      </div>
      <div class={styles.buttons}>
        <Button aria-expanded={isOpen} aria-controls={id} onClick={() => setOpen(!isOpen)}>
          {n > 0 ? t('filtersOn', { n }) : t('filters')}
        </Button>
        {n > 0 && (
          <Button variant="quiet" onClick={clearFilters}>
            {t('clearFilters')}
          </Button>
        )}
        <div class={styles.views} role="group" aria-label={t('view')}>
          {(['list', 'cards'] as const).map((name) => (
            <Button
              key={name}
              variant="quiet"
              aria-pressed={view === name}
              onClick={() => onView(name)}
            >
              {t(name)}
            </Button>
          ))}
        </div>
      </div>
      <div id={id} class={styles.filters} hidden={!isOpen}>
        {select('category', t('category'), t('allCategories'), options.category)}
        {select('type', t('documentType'), t('allTypes'), options.type)}
        {select('uploader', t('byUploader'), t('allPeople'), options.uploader)}
        {vault.role !== 'partial' && select('status', t('status'), t('allStatuses'), statuses)}
      </div>
    </div>
  );
}

function Bulk(p: { vault: OpenVault; files: ListedFile[]; onDone: () => void }): VNode {
  const { vault, onDone } = p;
  const [busy, setBusy] = useState<'trash' | 'download' | null>(null);
  const files = p.files.map(({ file }) => file);
  const movable = files.filter(({ can }) => can.canEdit);
  const trashable = files.filter((file) => mayTrash(vault, file));

  const run = (name: typeof busy, work: () => Promise<unknown>) => async () => {
    setBusy(name);
    await work();
    setBusy(null);
  };
  const tellRest = (n: number) => {
    if (n < files.length) toast(t('moveSome', { n: files.length - n }));
  };
  const move = async () => {
    const props = { vault, files: movable, mode: 'move' as const };
    if (!(await openDialog(() => import('./MoveDialog.tsx'), props))) return;
    tellRest(movable.length);
    onDone();
  };
  const trash = run('trash', async () => {
    if (!(await trashFiles(vault, trashable))) return;
    tellRest(trashable.length);
    onDone();
  });
  const download = run('download', async () => {
    const { downloadFiles } = await import('./transfers.ts');
    await downloadFiles(vault, files);
  });
  const mayMove =
    vault.editable.value &&
    movable.length > 0 &&
    (vault.role !== 'partial' || openPages(vault).length > 0);
  return (
    <div class={styles.buttons}>
      {mayMove && (
        <Button icon="folder" onClick={() => void move()}>
          {t('move')}
        </Button>
      )}
      <Button icon="download" busy={busy === 'download'} onClick={() => void download()}>
        {t('download')}
      </Button>
      {trashable.length > 0 && (
        <Button icon="trash" busy={busy === 'trash'} onClick={() => void trash()}>
          {t('delete')}
        </Button>
      )}
      <Button variant="quiet" onClick={onDone}>
        {t('clearSelection')}
      </Button>
    </div>
  );
}
