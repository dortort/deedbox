import type { ComponentChildren, VNode } from 'preact';
import { useEffect, useId, useRef } from 'preact/hooks';
import { Badge } from './Badge.tsx';
import styles from './Tabs.module.css';

export interface Tab {
  id: string;
  label: string;
  /** Nothing is shown for 0. */
  count?: number;
}

export function Tabs(p: {
  label: string;
  tabs: readonly Tab[];
  selected: string;
  onSelect: (id: string) => void;
  /** The panel of the selected tab. */
  children: ComponentChildren;
}): VNode {
  const id = useId();
  const listRef = useRef<HTMLDivElement>(null);

  // On a phone the list is wider than the screen, and an address can choose any tab.
  useEffect(() => {
    const list = listRef.current;
    const tab = list?.querySelector('[aria-selected=true]')?.getBoundingClientRect();
    if (!list || !tab) return;
    const { left, right } = list.getBoundingClientRect();
    // Not `scrollIntoView`, which would also move the page down to the tabs.
    if (tab.left < left) list.scrollLeft -= left - tab.left;
    else if (tab.right > right) list.scrollLeft += tab.right - right;
  }, [p.selected]);

  const onKeyDown = (event: KeyboardEvent) => {
    const at = p.tabs.findIndex((tab) => tab.id === p.selected);
    const next = {
      ArrowRight: p.tabs[(at + 1) % p.tabs.length],
      ArrowLeft: p.tabs.at(at - 1),
      Home: p.tabs[0],
      End: p.tabs.at(-1),
    }[event.key];
    if (!next) return;
    event.preventDefault();
    p.onSelect(next.id);
    listRef.current?.querySelectorAll<HTMLElement>('[role=tab]')[p.tabs.indexOf(next)]?.focus();
  };

  return (
    <div class={styles.wrap}>
      <div
        ref={listRef}
        role="tablist"
        aria-label={p.label}
        class={styles.list}
        onKeyDown={onKeyDown}
      >
        {p.tabs.map((tab) => {
          const selected = tab.id === p.selected;
          return (
            <button
              key={tab.id}
              id={`${id}-${tab.id}`}
              type="button"
              role="tab"
              aria-selected={selected}
              aria-controls={selected ? `${id}-panel` : undefined}
              tabIndex={selected ? 0 : -1}
              class={styles.tab}
              onClick={() => p.onSelect(tab.id)}
            >
              {tab.label}
              {tab.count ? <Badge tone="accent">{tab.count}</Badge> : null}
            </button>
          );
        })}
      </div>
      <div
        id={`${id}-panel`}
        role="tabpanel"
        aria-labelledby={`${id}-${p.selected}`}
        tabIndex={0}
        class={styles.panel}
      >
        {p.children}
      </div>
    </div>
  );
}
