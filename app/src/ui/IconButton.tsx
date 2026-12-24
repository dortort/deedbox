import type { ButtonHTMLAttributes, VNode } from 'preact';
import { Icon } from './Icon.tsx';
import type { IconName } from './Icon.tsx';
import styles from './IconButton.module.css';

export interface IconButtonProps extends Omit<ButtonHTMLAttributes, 'icon'> {
  icon: IconName;
  label: string;
}

export function IconButton({ icon, label, ...rest }: IconButtonProps): VNode {
  return (
    <button type="button" title={label} {...rest} class={styles.button} aria-label={label}>
      <Icon name={icon} />
    </button>
  );
}
