import type { InputHTMLAttributes, VNode } from 'preact';
import { useId } from 'preact/hooks';
import styles from './Checkbox.module.css';

export interface CheckboxProps extends Omit<
  InputHTMLAttributes,
  'onChange' | 'role' | 'type' | 'label'
> {
  label: string;
  help?: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
}

export function Checkbox({ label, help, onChange, ...rest }: CheckboxProps): VNode {
  const id = useId();
  return (
    <div class={styles.wrap}>
      <input
        {...rest}
        id={id}
        type="checkbox"
        class={styles.box}
        aria-describedby={help ? `${id}-help` : undefined}
        onChange={(event) => onChange(event.currentTarget.checked)}
      />
      <label for={id} class={styles.label}>
        {label}
      </label>
      {help && (
        <p id={`${id}-help`} class={styles.help}>
          {help}
        </p>
      )}
    </div>
  );
}
