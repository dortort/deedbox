import type { ComponentChildren, VNode } from 'preact';
import { Icon } from '../ui/Icon.tsx';
import type { IconName } from '../ui/Icon.tsx';
import { Link } from './router.ts';
import styles from './Crumb.module.css';

/** Leads from one thing to the screen it belongs to. It stands above the heading. */
export function Crumb(p: { href: string; icon: IconName; children: ComponentChildren }): VNode {
  return (
    <Link href={p.href} class={styles.crumb}>
      <Icon name={p.icon} />
      {p.children}
    </Link>
  );
}
