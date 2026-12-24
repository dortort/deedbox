import type { InputHTMLAttributes, VNode } from 'preact';
import { Field, splitField } from './Field.tsx';
import type { FieldProps } from './Field.tsx';
import styles from './Field.module.css';

export interface TextInputProps
  extends FieldProps, Omit<InputHTMLAttributes, keyof FieldProps | 'onChange' | 'role' | 'type'> {
  type?: 'text' | 'email' | 'tel' | 'url' | 'search' | 'password';
  value: string;
  /** Runs on every keystroke. */
  onChange: (value: string) => void;
}

export function TextInput(p: TextInputProps): VNode {
  const [field, { onChange, ...rest }] = splitField(p);
  return (
    <Field {...field}>
      {(control) => (
        <input
          {...({ type: 'text', ...rest } as InputHTMLAttributes)}
          {...control}
          class={styles.control}
          onInput={(event) => onChange(event.currentTarget.value)}
        />
      )}
    </Field>
  );
}
