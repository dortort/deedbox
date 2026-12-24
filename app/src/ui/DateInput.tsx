import type { InputHTMLAttributes, VNode } from 'preact';
import { useState } from 'preact/hooks';
import { Field, splitField } from './Field.tsx';
import type { FieldProps } from './Field.tsx';
import { t } from './strings.ts';
import styles from './Field.module.css';

export interface DateInputProps
  extends FieldProps, Omit<InputHTMLAttributes, keyof FieldProps | 'onChange' | 'role' | 'type'> {
  /** 'YYYY-MM-DD', or '' when empty. */
  value: string;
  onChange: (value: string) => void;
}

export function DateInput(p: DateInputProps): VNode {
  const [field, { value, onChange, onBlur, ...rest }] = splitField(p);
  // While a date is half typed the control reads as '', which must not clear the stored one, and
  // writing the stored one back would undo the typing.
  const [entry, setEntry] = useState<'whole' | 'typing' | 'left'>('whole');
  return (
    <Field {...field} error={entry === 'left' ? t('dateIncomplete') : (field.error ?? null)}>
      {(control) => (
        <input
          {...rest}
          {...control}
          type="date"
          value={entry === 'whole' ? value : ''}
          class={styles.control}
          onInput={(event) => {
            const { validity, value: next } = event.currentTarget;
            setEntry(validity.badInput ? 'typing' : 'whole');
            if (!validity.badInput) onChange(next);
          }}
          onBlur={(event) => {
            if (event.currentTarget.validity.badInput) setEntry('left');
            onBlur?.(event);
          }}
        />
      )}
    </Field>
  );
}
