import type { VNode } from 'preact';
import { useLayoutEffect, useRef } from 'preact/hooks';
import { today } from '../../core/dates.ts';
import type { ScopeItem } from '../../vault/formats.ts';
import type { OpenVault } from '../../vault/open.ts';
import { Combobox } from '../../ui/Combobox.tsx';
import { DateInput } from '../../ui/DateInput.tsx';
import { IconButton } from '../../ui/IconButton.tsx';
import { RadioCards } from '../../ui/RadioCards.tsx';
import { Select } from '../../ui/Select.tsx';
import { endOfDay, partKey, partName, partOf, personOptions, shareableParts } from './parts.ts';
import { t } from './strings.ts';
import styles from './members.module.css';

export interface AccessValue {
  role: 'full' | 'partial';
  scope: ScopeItem[];
  /** 'YYYY-MM-DD', or '' for no end. */
  until: string;
  pageId: string | null;
}

export interface AccessProblems {
  scope: string | null;
  until: string | null;
}

export const NO_PROBLEMS: AccessProblems = { scope: null, until: null };

export const hasProblem = ({ scope, until }: AccessProblems): boolean =>
  scope !== null || until !== null;

export function problemsWith(v: OpenVault, a: AccessValue): AccessProblems {
  return {
    scope: a.role === 'partial' && a.scope.length === 0 ? t('scopeNeeded') : null,
    until:
      a.until !== '' && Date.parse(endOfDay(a.until)) <= v.app.clock.now() ? t('untilPast') : null,
  };
}

/** Full or partial, what of it, until when, and whose record belongs to the person. */
export function AccessForm(p: {
  vault: OpenVault;
  value: AccessValue;
  problems: AccessProblems;
  onChange: (value: AccessValue) => void;
}): VNode {
  const { vault: v, value, problems } = p;
  const put = (change: Partial<AccessValue>) => p.onChange({ ...value, ...change });
  const people = personOptions(v);
  return (
    <>
      <RadioCards
        legend={t('access')}
        value={value.role}
        options={[
          {
            value: 'full',
            label: t('full'),
            help: t(v.driveId === null ? 'fullHelp' : 'fullDriveHelp'),
          },
          { value: 'partial', label: t('partial'), help: t('partialHelp') },
        ]}
        onChange={(role) => put({ role })}
      />
      {value.role === 'partial' && (
        <ScopeChooser
          vault={v}
          scope={value.scope}
          error={problems.scope}
          onChange={(scope) => put({ scope })}
        />
      )}
      <DateInput
        label={t('until')}
        help={t('untilHelp')}
        error={problems.until}
        optional
        min={today(v.app.clock.now())}
        value={value.until}
        onChange={(until) => put({ until })}
      />
      {people.length > 0 && (
        <Combobox
          label={t('person')}
          help={t('personHelp')}
          optional
          options={people}
          value={value.pageId}
          onChange={(pageId) => put({ pageId })}
        />
      )}
    </>
  );
}

function ScopeChooser(p: {
  vault: OpenVault;
  scope: readonly ScopeItem[];
  error: string | null;
  onChange: (scope: ScopeItem[]) => void;
}): VNode {
  const { vault: v, scope } = p;
  const chosen = new Set(scope.map(partKey));
  const options = shareableParts(v).filter(({ value }) => !chosen.has(value));
  const accesses = [
    { value: 'view', label: t('view') },
    { value: 'edit', label: t('edit') },
  ];
  const ref = useRef<HTMLDivElement>(null);
  /** The place of the part that was just left out, whose button had the focus. */
  const gapRef = useRef<number | null>(null);
  useLayoutEffect(() => {
    if (gapRef.current === null) return;
    const rows = [...(ref.current?.querySelectorAll('li') ?? [])];
    const next = rows[Math.min(gapRef.current, rows.length - 1)]?.querySelector('button');
    (next ?? ref.current?.querySelector('input'))?.focus();
    gapRef.current = null;
  }, [scope]);
  return (
    <div class={styles.scope} ref={ref}>
      <Combobox
        label={t('scope')}
        help={t('scopeHelp')}
        error={p.error}
        required
        options={options}
        value={null}
        onChange={(key) => {
          if (key !== null) p.onChange([...scope, { ...partOf(key), access: 'view' }]);
        }}
      />
      {scope.length > 0 && (
        <ul class={styles.parts} aria-label={t('chosen')}>
          {scope.map((part, i) => {
            const name = partName(v, part) ?? t('goneThing');
            const others = scope.filter((other) => other !== part);
            return (
              <li key={partKey(part)} class={styles.part}>
                <span class={styles.partName}>{name}</span>
                <Select
                  label={t('accessTo', { name })}
                  hideLabel
                  required
                  options={accesses}
                  value={part.access}
                  onChange={(access) =>
                    p.onChange(
                      scope.map((one) =>
                        one === part ? { ...one, access: access as ScopeItem['access'] } : one,
                      ),
                    )
                  }
                />
                <IconButton
                  icon="close"
                  label={t('leaveOut', { name })}
                  onClick={() => {
                    gapRef.current = i;
                    p.onChange(others);
                  }}
                />
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
