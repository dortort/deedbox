import type { ButtonHTMLAttributes, ComponentChildren, VNode } from 'preact';
import { Icon } from './Icon.tsx';
import type { IconName } from './Icon.tsx';
import { Spinner } from './Spinner.tsx';
import styles from './Button.module.css';

export type ButtonVariant = 'primary' | 'secondary' | 'quiet' | 'danger';

/** For a link that leads on like a button does. */
export function buttonClass(variant: ButtonVariant = 'secondary'): string {
  return `${styles.button} ${styles[variant]}`;
}

export interface ButtonProps extends Omit<ButtonHTMLAttributes, 'icon'> {
  variant?: ButtonVariant;
  icon?: IconName;
  /** Ignores clicks but keeps the focus, which a disabled button would lose. */
  busy?: boolean;
  children: ComponentChildren;
}

export function Button({
  variant = 'secondary',
  icon,
  busy = false,
  children,
  onClick,
  ...rest
}: ButtonProps): VNode {
  return (
    <button
      type="button"
      {...rest}
      class={buttonClass(variant)}
      aria-disabled={busy || undefined}
      onClick={(event) => {
        if (busy) event.preventDefault();
        else onClick?.(event);
      }}
    >
      {busy ? <Spinner /> : icon && <Icon name={icon} />}
      {children}
    </button>
  );
}
