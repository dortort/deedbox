import type { ComponentChildren, VNode } from 'preact';
import { useId } from 'preact/hooks';
import { Icon } from './Icon.tsx';
import { t } from './strings.ts';
import styles from './Field.module.css';

export interface FieldProps {
  label: string;
  /** Keeps the label for screen readers only, where the surroundings already show it. */
  hideLabel?: boolean;
  help?: string;
  error?: string | null;
  required?: boolean;
  /** Marks the field as optional, in forms where most fields are required. */
  optional?: boolean;
}

export interface ControlProps {
  id: string;
  required: boolean;
  'aria-describedby': string | undefined;
  'aria-invalid': true | undefined;
}

export function Field(
  p: FieldProps & { children: (control: ControlProps) => ComponentChildren },
): VNode {
  const id = useId();
  const described = [p.help && `${id}-help`, p.error && `${id}-error`].filter(Boolean).join(' ');
  return (
    <div class={styles.field}>
      <label for={id} class={p.hideLabel ? 'visually-hidden' : styles.label}>
        {p.label}
        {p.optional && <span class={styles.optional}> ({t('optional')})</span>}
      </label>
      {p.children({
        id,
        required: p.required ?? false,
        'aria-describedby': described || undefined,
        'aria-invalid': p.error ? true : undefined,
      })}
      {p.help && (
        <p id={`${id}-help`} class={styles.help}>
          {p.help}
        </p>
      )}
      {p.error && (
        <p id={`${id}-error`} class={styles.error} role="alert">
          <Icon name="warning" />
          {p.error}
        </p>
      )}
    </div>
  );
}

/** Separates what belongs to the field from what belongs to the native control. */
export function splitField<P extends FieldProps>(p: P): [FieldProps, Omit<P, keyof FieldProps>] {
  const { label, hideLabel, help, error, required, optional, ...control } = p;
  const field: FieldProps = { label, error: error ?? null };
  if (hideLabel) field.hideLabel = true;
  if (help) field.help = help;
  if (required) field.required = true;
  if (optional) field.optional = true;
  return [field, control];
}
