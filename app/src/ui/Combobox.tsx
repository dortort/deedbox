import type { VNode } from 'preact';
import { useLayoutEffect, useRef, useState } from 'preact/hooks';
import { Field, splitField } from './Field.tsx';
import type { FieldProps } from './Field.tsx';
import { usePlacement } from './place.ts';
import type { SelectOption } from './Select.tsx';
import { t } from './strings.ts';
import fieldStyles from './Field.module.css';
import styles from './Combobox.module.css';

export interface ComboboxProps extends FieldProps {
  options: readonly (SelectOption & { hint?: string })[];
  value: string | null;
  onChange: (value: string | null) => void;
  placeholder?: string;
}

function folded(text: string): string {
  return text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
}

export function Combobox(p: ComboboxProps): VNode {
  const [field, { options, value, onChange, placeholder }] = splitField(p);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  /** Null while the field shows the chosen option instead of a search. */
  const [query, setQuery] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);

  const chosen = options.find((option) => option.value === value);
  const wanted = folded(query ?? '');
  const matches = wanted
    ? options.filter((option) => folded(`${option.label} ${option.hint ?? ''}`).includes(wanted))
    : options;

  useLayoutEffect(() => {
    if (open) listRef.current?.showPopover();
    else listRef.current?.hidePopover();
  }, [open]);
  // After the effect above, because a hidden popover has no size to place.
  usePlacement(open, inputRef, listRef, { matchWidth: true });
  useLayoutEffect(() => {
    if (open)
      listRef.current?.querySelector('[aria-selected=true]')?.scrollIntoView({ block: 'nearest' });
  }, [open, active]);

  const show = () => {
    if (open) return;
    setActive(
      Math.max(
        0,
        matches.findIndex((option) => option.value === value),
      ),
    );
    setOpen(true);
  };
  const reset = () => {
    setOpen(false);
    setQuery(null);
  };
  const choose = (next: string | null) => {
    reset();
    if (next !== value) onChange(next);
  };

  const onKeyDown = (event: KeyboardEvent) => {
    if (event.isComposing) return;
    const last = matches.length - 1;
    if (event.key === 'ArrowDown') {
      if (open) setActive(active >= last ? 0 : active + 1);
      else show();
    } else if (event.key === 'ArrowUp') {
      if (open) setActive(active <= 0 ? last : active - 1);
      else show();
    } else if (event.key === 'Enter' && open) {
      const option = matches[active];
      if (option) choose(option.value);
    } else if (event.key === 'Escape' && (open || query !== null)) {
      reset();
      // Otherwise the same key press would also close the dialog around the field.
      event.stopPropagation();
    } else {
      return;
    }
    event.preventDefault();
  };

  return (
    <Field {...field}>
      {(control) => {
        const listId = `${control.id}-list`;
        const optionId = (index: number) => `${listId}-${index}`;
        return (
          <>
            <input
              {...control}
              ref={inputRef}
              type="text"
              role="combobox"
              class={fieldStyles.control}
              autocomplete="off"
              spellcheck={false}
              placeholder={placeholder}
              aria-autocomplete="list"
              aria-expanded={open}
              aria-controls={listId}
              aria-activedescendant={open && matches[active] ? optionId(active) : undefined}
              value={query ?? chosen?.label ?? ''}
              onClick={show}
              onKeyDown={onKeyDown}
              onInput={(event) => {
                setQuery(event.currentTarget.value);
                setActive(0);
                setOpen(true);
              }}
              onBlur={() => {
                if (query === '' && !field.required) choose(null);
                else reset();
              }}
            />
            <div
              ref={listRef}
              popover="manual"
              class={styles.popover}
              // The field must keep the focus while an option is pressed.
              onMouseDown={(event) => event.preventDefault()}
            >
              <div id={listId} role="listbox" aria-label={field.label}>
                {open &&
                  matches.map((option, index) => (
                    <div
                      key={option.value}
                      id={optionId(index)}
                      role="option"
                      aria-selected={index === active}
                      class={styles.option}
                      onClick={() => choose(option.value)}
                    >
                      {option.label}
                      {option.hint && <span class={styles.hint}>{option.hint}</span>}
                    </div>
                  ))}
              </div>
              {matches.length === 0 && (
                <p class={styles.none} aria-hidden="true">
                  {t('noMatches')}
                </p>
              )}
            </div>
            <span class="visually-hidden" role="status">
              {open && matches.length === 0 ? t('noMatches') : ''}
            </span>
          </>
        );
      }}
    </Field>
  );
}
