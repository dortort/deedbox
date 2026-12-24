import type { TextareaHTMLAttributes, VNode } from 'preact';
import { Field, splitField } from './Field.tsx';
import type { FieldProps } from './Field.tsx';
import styles from './Field.module.css';

export interface TextAreaProps
  extends FieldProps, Omit<TextareaHTMLAttributes, keyof FieldProps | 'onChange'> {
  value: string;
  /** Runs on every keystroke. */
  onChange: (value: string) => void;
}

export function TextArea(p: TextAreaProps): VNode {
  const [field, { onChange, ...rest }] = splitField(p);
  return (
    <Field {...field}>
      {(control) => (
        <textarea
          rows={3}
          {...rest}
          {...control}
          class={`${styles.control} ${styles.area}`}
          onInput={(event) => onChange(event.currentTarget.value)}
        />
      )}
    </Field>
  );
}
