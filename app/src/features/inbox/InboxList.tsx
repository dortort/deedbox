import type { VNode } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import { accept } from '../../inbox/accept.ts';
import { forEach, MOST } from '../../inbox/bulk.ts';
import { extractionsOf } from '../../inbox/extraction.ts';
import type { Extraction } from '../../inbox/extraction.ts';
import { clearDecision } from '../../inbox/plan.ts';
import { formatBytes, formatInstant } from '../../i18n/format.ts';
import { openDialog } from '../../shell/dialogs.tsx';
import { Link } from '../../shell/router.ts';
import { Badge } from '../../ui/Badge.tsx';
import { Button, buttonClass } from '../../ui/Button.tsx';
import { Checkbox } from '../../ui/Checkbox.tsx';
import { EmptyState } from '../../ui/EmptyState.tsx';
import { Icon } from '../../ui/Icon.tsx';
import { Progress } from '../../ui/Progress.tsx';
import type { VaultFile } from '../../vault/model.ts';
import type { OpenVault } from '../../vault/open.ts';
import { findDuplicateOf } from '../../vault/ops/files.ts';
import { deleteFiles, tell } from './acting.tsx';
import { lineOf, newTitle, recordName } from './names.ts';
import { t } from './strings.ts';
import styles from './inbox.module.css';

interface Item {
  file: VaultFile;
  extraction: Extraction | undefined;
}

interface Work {
  label: string;
  done: number;
  of: number;
}

/** Everything that waits in the Inbox, the newest first. Home shows it in a tab too. */
export default function InboxList(p: { vault: OpenVault }): VNode {
  const { vault } = p;
  const [limit, setLimit] = useState(MOST);
  const [ticked, setTicked] = useState<ReadonlySet<string>>(new Set());
  const [work, setWork] = useState<Work | null>(null);
  const rootRef = useRef<HTMLDivElement>(null);

  const isBusy = work !== null;
  const wasBusyRef = useRef(false);
  useEffect(() => {
    // The buttons of what has just been filed or deleted are gone, and the focus with them.
    const isLost = document.activeElement === document.body;
    if (wasBusyRef.current && !isBusy && isLost) {
      rootRef.current?.querySelector<HTMLElement>('input, a')?.focus();
    }
    wasBusyRef.current = isBusy;
  }, [isBusy]);

  const extractions = extractionsOf(vault);
  const items = [...vault.model.files.value.values()]
    .filter(({ status }) => status === 'inbox')
    .toSorted((a, b) => b.item.createdTime.localeCompare(a.item.createdTime))
    .map((file): Item => ({ file, extraction: extractions.get(file.id) }));
  const chosen = items.filter(({ file }) => ticked.has(file.id));
  const mayChange = vault.editable.value;

  if (items.length === 0 && !work) {
    return (
      <div ref={rootRef}>
        <EmptyState
          icon="inbox"
          title={t('empty')}
          action={
            <Link href="/add" class={buttonClass('primary')}>
              <Icon name="add" />
              {t('add')}
            </Link>
          }
        >
          <p>{t('emptyHelp')}</p>
        </EmptyState>
      </div>
    );
  }

  const clear = () => {
    // The button for it goes with the selection.
    rootRef.current?.querySelector('input')?.focus();
    setTicked(new Set());
  };
  const during = async (label: string, of: number, run: (on: (n: number) => void) => unknown) => {
    setWork({ label, done: 0, of });
    await run((done) => setWork({ label, done, of }));
    setWork(null);
  };

  const acceptAll = (files: readonly Item[]) =>
    during(t('filingAll'), files.length, async (onProgress) => {
      // One after the other, because the first may make the record that the next belongs to.
      const ended = await forEach(
        files,
        async ({ extraction, file }) => {
          const decision = clearDecision(vault, file, extraction, newTitle);
          if (!decision) throw new Error('this item needs a decision');
          await accept(vault, file.id, decision);
        },
        { atOnce: 1, onProgress },
      );
      const [only] = ended.done;
      const at = only && vault.model.files.peek().get(only.file.id);
      const message =
        at && ended.done.length === 1
          ? t('accepted', { name: at.item.name, record: recordName(vault, at.pageId) })
          : t('acceptedMany', { n: ended.done.length });
      tell(message, ended);
      clear();
    });
  const deleteAll = (files: readonly VaultFile[]) =>
    during(t('deleting'), files.length, async (onProgress) => {
      if (await deleteFiles(vault, files, onProgress)) clear();
    });
  const moveAll = async (files: readonly VaultFile[]) => {
    if (await openDialog(() => import('./MoveDialog.tsx'), { vault, files })) clear();
  };

  const most = Math.min(items.length, MOST);
  const clearOnes = chosen.filter(({ file, extraction }) =>
    clearDecision(vault, file, extraction, newTitle),
  );
  const movable = chosen.map(({ file }) => file).filter(({ can }) => can.canEdit);
  return (
    <div ref={rootRef} class={styles.list}>
      <div class={styles.bar}>
        <Checkbox
          label={
            chosen.length > 0
              ? t('selected', { n: chosen.length })
              : most < items.length
                ? t('selectFirst', { n: most })
                : t('selectAll')
          }
          checked={chosen.length > 0 && chosen.length === most}
          indeterminate={chosen.length > 0 && chosen.length < most}
          disabled={work !== null || !mayChange}
          onChange={(isTicked) =>
            setTicked(new Set(isTicked ? items.slice(0, MOST).map(({ file }) => file.id) : []))
          }
        />
        {chosen.length > 0 && !work && (
          <div class={styles.buttons}>
            {clearOnes.length > 0 && (
              <Button variant="primary" icon="check" onClick={() => void acceptAll(clearOnes)}>
                {t('acceptClear', { n: clearOnes.length })}
              </Button>
            )}
            <Button icon="folder" onClick={() => void moveAll(movable)}>
              {t('bulkMove')}
            </Button>
            <Button icon="trash" onClick={() => void deleteAll(movable)}>
              {t('delete')}
            </Button>
            <Button variant="quiet" onClick={clear}>
              {t('clear')}
            </Button>
          </div>
        )}
        {work && <Progress label={work.label} value={work.done} max={work.of} />}
      </div>
      <ul class={styles.items}>
        {items.slice(0, limit).map((item) => (
          <Row
            key={item.file.id}
            vault={vault}
            item={item}
            isTicked={ticked.has(item.file.id)}
            isIdle={mayChange && !work}
            onTick={(isTicked) => {
              const next = new Set(ticked);
              if (!isTicked) next.delete(item.file.id);
              else if (chosen.length < MOST) next.add(item.file.id);
              setTicked(next);
            }}
            onAccept={() => void acceptAll([item])}
            onDelete={() => void deleteAll([item.file])}
          />
        ))}
      </ul>
      {items.length > limit && (
        <Button onClick={() => setLimit(limit + MOST)}>
          {t('showMore', { n: Math.min(MOST, items.length - limit) })}
        </Button>
      )}
    </div>
  );
}

function Row(p: {
  vault: OpenVault;
  item: Item;
  isTicked: boolean;
  isIdle: boolean;
  onTick: (isTicked: boolean) => void;
  onAccept: () => void;
  onDelete: () => void;
}): VNode {
  const { isIdle, isTicked, item, vault } = p;
  const { file, extraction } = item;
  const { name, size, mimeType, createdTime } = file.item;
  const { text, tone } = lineOf(vault, file, extraction);
  const isDouble = findDuplicateOf(vault, file.id) !== null;
  const isClear = clearDecision(vault, file, extraction, newTitle) !== null;
  const href = `/inbox/${file.id}`;
  return (
    <li class={`${styles.row} ${isTicked ? styles.ticked : ''}`}>
      <label class={styles.tick}>
        <input
          type="checkbox"
          checked={isTicked}
          disabled={!isIdle}
          aria-label={t('selectOne', { name })}
          onChange={(event) => p.onTick(event.currentTarget.checked)}
        />
      </label>
      <span class={styles.icon}>
        <Icon name={mimeType.startsWith('image/') ? 'camera' : 'file'} />
      </span>
      <div class={styles.about}>
        <Link href={href} class={styles.name}>
          {name}
        </Link>
        <span class={styles.facts}>
          {formatBytes(Number(size ?? 0))} · {formatInstant(createdTime)}
        </span>
        <span class={styles.line}>
          {tone === 'warn' ? <Badge tone="warn">{text}</Badge> : text}
        </span>
      </div>
      <div class={styles.buttons}>
        {isDouble && isIdle && (
          <>
            <Button icon="trash" aria-label={t('deleteOne', { name })} onClick={p.onDelete}>
              {t('delete')}
            </Button>
            <Link href={href} class={buttonClass('quiet')} aria-label={t('anywayOne', { name })}>
              {t('acceptAnyway')}
            </Link>
          </>
        )}
        {isClear && isIdle && (
          <Button icon="check" aria-label={t('acceptOne', { name })} onClick={p.onAccept}>
            {t('accept')}
          </Button>
        )}
        {!isDouble && (
          <Link href={href} class={buttonClass('quiet')} aria-label={t('reviewOne', { name })}>
            {t('review')}
          </Link>
        )}
      </div>
    </li>
  );
}
