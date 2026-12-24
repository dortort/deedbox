import type { SelectHTMLAttributes, VNode } from 'preact';
import { Field, splitField } from './Field.tsx';
import type { FieldProps } from './Field.tsx';
import { Icon } from './Icon.tsx';
import { t } from './strings.ts';
import styles from './Field.module.css';

export interface SelectOption {
  value: string;
  label: string;
}

export interface SelectProps
  extends
    FieldProps,
    Omit<SelectHTMLAttributes, keyof FieldProps | 'onChange' | 'multiple' | 'role' | 'size'> {
  /** '' when nothing is chosen. */
  value: string;
  options: readonly SelectOption[];
  onChange: (value: string) => void;
}

export function Select(p: SelectProps): VNode {
  const [field, { options, onChange, ...rest }] = splitField(p);
  const canBeEmpty = !field.required || p.value === '';
  return (
    <Field {...field}>
      {(control) => (
        <div class={styles.selectWrap}>
          <select
            {...rest}
            {...control}
            class={`${styles.control} ${styles.select}`}
            onChange={(event) => onChange(event.currentTarget.value)}
          >
            {canBeEmpty && !options.some((option) => option.value === '') && (
              <option value="">{t('chooseOption')}</option>
            )}
            {options.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>
          <Icon name="chevron-down" />
        </div>
      )}
    </Field>
  );
}
