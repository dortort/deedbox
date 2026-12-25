import type { VNode } from 'preact';
import { useId } from 'preact/hooks';
import styles from './RadioCards.module.css';

export interface RadioCardsProps<T extends string> {
  legend: string;
  value: T;
  options: readonly { value: T; label: string; help: string }[];
  disabled?: boolean;
  onChange: (value: T) => void;
}

/** One choice of a few that each need a sentence of explanation. */
export function RadioCards<T extends string>(p: RadioCardsProps<T>): VNode {
  const name = useId();
  return (
    <fieldset class={styles.options}>
      <legend>{p.legend}</legend>
      {p.options.map(({ value, label, help }) => (
        <label key={value} class={styles.option}>
          <input
            type="radio"
            name={name}
            checked={p.value === value}
            disabled={p.disabled}
            onChange={() => p.onChange(value)}
          />
          <strong>{label}</strong>
          <span>{help}</span>
        </label>
      ))}
    </fieldset>
  );
}
