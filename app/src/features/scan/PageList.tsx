import type { ComponentChildren, VNode } from 'preact';
import { useLayoutEffect, useRef } from 'preact/hooks';
import type { ScanDraft, ScanPage } from '../../scan/draft.ts';
import type { Look } from '../../scan/pixels.ts';
import { attempt } from '../../shell/attempt.ts';
import { openDialog } from '../../shell/dialogs.tsx';
import { toast } from '../../shell/toasts.tsx';
import { Icon } from '../../ui/Icon.tsx';
import { IconButton } from '../../ui/IconButton.tsx';
import { Menu } from '../../ui/Menu.tsx';
import { SortableList } from '../../ui/SortableList.tsx';
import { t } from './strings.ts';
import { usePicture } from './usePicture.ts';
import styles from './scan.module.css';

export function PageList(p: {
  scan: ScanDraft;
  onRetake: (id: string) => void;
  /** After the last page is deleted, when there is nothing left here to have the focus. */
  onEmpty: () => void;
  /** Buttons for all pages together. */
  actions: ComponentChildren;
}): VNode {
  const { scan, onRetake, onEmpty, actions } = p;
  const pages = scan.pages.value;
  const listRef = useRef<HTMLDivElement>(null);
  const focusRef = useRef<number | null>(null);

  // The button that was pressed goes with its page.
  useLayoutEffect(() => {
    if (focusRef.current === null) return;
    const rows = listRef.current?.querySelectorAll<HTMLElement>('[data-page]') ?? [];
    rows[Math.min(focusRef.current, rows.length - 1)]?.focus();
    focusRef.current = null;
  });

  const remove = (id: string, n: number) =>
    attempt(async () => {
      if (pages.length === 1) onEmpty();
      else focusRef.current = n - 1;
      const bringBack = await scan.remove(id);
      const run = () => void attempt(bringBack, t('notKept'));
      toast(t('removed', { n }), { action: { label: t('undo'), run } });
    });

  const items = pages.map((page, i) => ({
    id: page.id,
    label: t('page', { n: i + 1 }),
    page,
    n: i + 1,
  }));
  return (
    <div ref={listRef} class={styles.pages}>
      <div class={styles.head}>
        <p class={styles.muted}>{t('pagesHelp')}</p>
        {actions}
      </div>
      <SortableList
        label={t('pages', { n: pages.length })}
        items={items}
        onReorder={(ids) => void attempt(() => scan.reorder(ids), t('notKept'))}
      >
        {({ page, n }) => (
          <Row
            page={page}
            n={n}
            look={scan.choices.value.look}
            onCorners={async () => {
              const quad = await openDialog(() => import('./CornersDialog.tsx'), { page, n });
              // Now somebody has seen where the corners are.
              if (quad)
                await attempt(() => scan.change(page.id, { quad, found: true }), t('notKept'));
            }}
            onTurn={() =>
              attempt(() => scan.change(page.id, { turns: (page.turns + 1) % 4 }), t('notKept'))
            }
            onRetake={() => onRetake(page.id)}
            onRemove={() => remove(page.id, n)}
          />
        )}
      </SortableList>
    </div>
  );
}

function Row(p: {
  page: ScanPage;
  n: number;
  look: Look;
  onCorners: () => Promise<unknown>;
  onTurn: () => Promise<unknown>;
  onRetake: () => void;
  onRemove: () => Promise<unknown>;
}): VNode {
  const { page, n, look } = p;
  const url = usePicture(page, look);
  return (
    <div class={styles.row}>
      <button
        type="button"
        class={styles.thumb}
        data-page={page.id}
        aria-label={t('adjust', { n })}
        title={t('adjust', { n })}
        onClick={() => void p.onCorners()}
      >
        {url ? <img src={url} alt="" /> : <Icon name="file" />}
      </button>
      <div class={styles.about}>
        <strong>{t('page', { n })}</strong>
        {!page.found && <p class={styles.muted}>{t('wholePhoto')}</p>}
        <div class={styles.tools}>
          <IconButton icon="refresh" label={t('turn', { n })} onClick={() => void p.onTurn()} />
          <Menu
            label={t('actionsFor', { n })}
            icon="more"
            iconOnly
            items={[
              { id: 'retake', label: t('retake'), icon: 'camera', onSelect: p.onRetake },
              {
                id: 'remove',
                label: t('remove'),
                icon: 'trash',
                danger: true,
                onSelect: () => void p.onRemove(),
              },
            ]}
          />
        </div>
      </div>
    </div>
  );
}
