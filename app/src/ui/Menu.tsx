import type { ComponentChildren, VNode } from 'preact';
import { useId, useRef, useState } from 'preact/hooks';
import { Badge } from './Badge.tsx';
import { buttonClass } from './Button.tsx';
import type { ButtonVariant } from './Button.tsx';
import { Icon } from './Icon.tsx';
import type { IconName } from './Icon.tsx';
import { usePlacement } from './place.ts';
import styles from './Menu.module.css';

export interface MenuItem {
  id: string;
  label: string;
  icon?: IconName;
  /** Shown after the label, unless it is 0. */
  count?: number;
  danger?: boolean;
  /** Set for an item that is one of several choices. */
  checked?: boolean;
  onSelect: () => void | Promise<void>;
}

export interface MenuProps {
  /** Names the menu, and the button too unless it has children, whose text then names it. */
  label: string;
  icon?: IconName;
  iconOnly?: boolean;
  variant?: ButtonVariant;
  class?: string;
  children?: ComponentChildren;
  items: readonly MenuItem[];
}

export function Menu(p: MenuProps): VNode {
  const id = useId();
  const buttonRef = useRef<HTMLButtonElement>(null);
  const popoverRef = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  usePlacement(open, buttonRef, popoverRef);

  const entries = () => [
    ...(popoverRef.current?.querySelectorAll<HTMLElement>('[data-menu-item]') ?? []),
  ];

  const onKeyDown = (event: KeyboardEvent) => {
    const all = entries();
    const at = all.indexOf(document.activeElement as HTMLElement);
    const target = {
      ArrowDown: all[(at + 1) % all.length],
      ArrowUp: all.at(at <= 0 ? -1 : at - 1),
      Home: all[0],
      End: all.at(-1),
    }[event.key];
    if (target) {
      event.preventDefault();
      target.focus();
    } else if (event.key === 'Tab') {
      popoverRef.current?.hidePopover();
    }
  };

  return (
    <>
      <button
        ref={buttonRef}
        type="button"
        class={p.class ?? buttonClass(p.variant ?? 'quiet')}
        aria-label={p.iconOnly ? p.label : undefined}
        title={p.iconOnly ? p.label : undefined}
        aria-haspopup="menu"
        aria-expanded={open}
        popovertarget={id}
        onKeyDown={(event) => {
          // The focus moves a moment after the menu opens, and somebody may type faster.
          if (popoverRef.current?.matches(':popover-open')) return onKeyDown(event);
          if (event.key !== 'ArrowDown') return;
          event.preventDefault();
          event.currentTarget.click();
        }}
      >
        {p.icon && <Icon name={p.icon} />}
        {p.children ?? (!p.iconOnly && p.label)}
      </button>
      <div
        ref={popoverRef}
        id={id}
        popover="auto"
        role="menu"
        aria-label={p.label}
        class={styles.menu}
        onKeyDown={onKeyDown}
        onToggle={(event) => {
          const opened = event.newState === 'open';
          setOpen(opened);
          if (opened && !event.currentTarget.contains(document.activeElement)) {
            entries()[0]?.focus();
          }
        }}
      >
        {p.items.map((item) => (
          <button
            key={item.id}
            type="button"
            role={item.checked === undefined ? 'menuitem' : 'menuitemradio'}
            aria-checked={item.checked}
            tabIndex={-1}
            data-menu-item
            class={`${styles.item} ${item.danger ? styles.danger : ''}`}
            onClick={() => {
              popoverRef.current?.hidePopover();
              void item.onSelect();
            }}
          >
            {item.icon && <Icon name={item.icon} />}
            <span class={styles.label}>{item.label}</span>
            {item.count ? <Badge tone="accent">{item.count}</Badge> : null}
            {item.checked && <Icon name="check" />}
          </button>
        ))}
      </div>
    </>
  );
}
