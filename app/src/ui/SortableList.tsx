import type { ComponentChildren, VNode } from 'preact';
import { useLayoutEffect, useRef, useState } from 'preact/hooks';
import { Icon } from './Icon.tsx';
import { IconButton } from './IconButton.tsx';
import { t } from './strings.ts';
import styles from './SortableList.module.css';

export interface SortableItem {
  id: string;
  /** Names the item in its move buttons and announcements. */
  label: string;
}

function moved(ids: string[], id: string, to: number): string[] {
  const rest = ids.filter((other) => other !== id);
  rest.splice(to, 0, id);
  return rest;
}

export function SortableList<T extends SortableItem>(p: {
  label: string;
  items: readonly T[];
  children: (item: T) => ComponentChildren;
  /** All IDs in their new order. */
  onReorder: (ids: string[]) => void;
}): VNode {
  const listRef = useRef<HTMLUListElement>(null);
  const pressedRef = useRef<HTMLElement | null>(null);
  /** The order under the pointer, until it is dropped or given up. */
  const [drag, setDrag] = useState<{ id: string; ids: string[] } | null>(null);
  const [said, setSaid] = useState('');

  const ids = p.items.map((item) => item.id);
  const byId = new Map(p.items.map((item) => [item.id, item]));
  const shown = (drag?.ids ?? ids).flatMap((id) => byId.get(id) ?? []);

  // Moving a row in the document takes the focus from the button inside it.
  useLayoutEffect(() => {
    pressedRef.current?.focus();
    pressedRef.current = null;
  });

  const commit = (id: string, next: string[]) => {
    if (next.every((other, i) => other === ids[i])) return;
    const item = byId.get(id)?.label ?? '';
    setSaid(t('moved', { item, n: next.indexOf(id) + 1, total: next.length }));
    p.onReorder(next);
  };

  const step = (id: string, by: -1 | 1, button: HTMLElement) => {
    const to = ids.indexOf(id) + by;
    if (to < 0 || to >= ids.length) return;
    pressedRef.current = button;
    commit(id, moved(ids, id, to));
  };

  const onPointerMove = (event: PointerEvent) => {
    if (!drag) return;
    const rows = [...(listRef.current?.children ?? [])];
    const others = rows.filter((_, i) => drag.ids[i] !== drag.id);
    const passed = others.filter((row) => {
      const box = row.getBoundingClientRect();
      return event.clientY > box.top + box.height / 2;
    });
    const next = moved(drag.ids, drag.id, passed.length);
    if (next.some((id, i) => id !== drag.ids[i])) setDrag({ id: drag.id, ids: next });
  };

  const drop = () => {
    if (drag) commit(drag.id, drag.ids);
    setDrag(null);
  };

  return (
    <>
      <ul
        ref={listRef}
        class={styles.list}
        aria-label={p.label}
        onPointerMove={onPointerMove}
        onPointerUp={drop}
        onPointerCancel={() => setDrag(null)}
        onKeyDown={(event) => event.key === 'Escape' && setDrag(null)}
      >
        {shown.map((item, index) => (
          <li key={item.id} class={`${styles.row} ${drag?.id === item.id ? styles.dragged : ''}`}>
            <span
              class={styles.handle}
              data-handle
              onPointerDown={(event) => {
                if (event.button !== 0) return;
                listRef.current?.setPointerCapture(event.pointerId);
                setDrag({ id: item.id, ids });
              }}
            >
              <Icon name="drag" />
            </span>
            <div class={styles.content}>{p.children(item)}</div>
            <IconButton
              icon="up"
              label={t('moveUp', { item: item.label })}
              aria-disabled={index === 0}
              onClick={(event) => step(item.id, -1, event.currentTarget)}
            />
            <IconButton
              icon="down"
              label={t('moveDown', { item: item.label })}
              aria-disabled={index === shown.length - 1}
              onClick={(event) => step(item.id, 1, event.currentTarget)}
            />
          </li>
        ))}
      </ul>
      <span class="visually-hidden" role="status">
        {said}
      </span>
    </>
  );
}
