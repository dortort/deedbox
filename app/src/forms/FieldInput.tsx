import type { FieldDef } from '@deedbox/registry';
import { normaliseField } from '@deedbox/registry/fields.ts';
import { validate } from '@deedbox/registry/validators.ts';
import type { ComponentChildren, VNode } from 'preact';
import { useId, useLayoutEffect, useRef, useState } from 'preact/hooks';
import { registryLabel } from '../i18n/messages.ts';
import { Button } from '../ui/Button.tsx';
import { Combobox } from '../ui/Combobox.tsx';
import { DateInput } from '../ui/DateInput.tsx';
import { IconButton } from '../ui/IconButton.tsx';
import { Masked } from '../ui/Masked.tsx';
import { Select } from '../ui/Select.tsx';
import { TextArea } from '../ui/TextArea.tsx';
import { TextInput } from '../ui/TextInput.tsx';
import type { Address, FieldValue, Money, Share } from '../vault/formats.ts';
import { regionCurrency } from './currencies.ts';
import { countryChoices, currencyChoices } from './names.ts';
import { decimalText, exampleNumber } from './numbers.ts';
import { t } from './strings.ts';
import { inputText, parseInput, parseMoney, valueText } from './values.ts';
import type { Parsed, Problem } from './values.ts';
import styles from './forms.module.css';

export interface FieldInputProps {
  def: FieldDef;
  value: FieldValue | null;
  /** Runs while the person types, but only with values that fit. Null means empty. */
  onChange: (value: FieldValue | null) => void;
  /** Whether what is typed fits. As long as it does not, `value` is out of date. */
  onProblem?: (isWrong: boolean) => void;
  /** Offered for a new amount. Default: by the region of the browser. */
  currency?: string;
}

function problemText(problem: Problem): string {
  return problem === 'notNumber' ? t(problem, { example: exampleNumber() }) : t(problem);
}

/**
 * What is typed stays as it is until the person leaves the control, and then gives way to the
 * stored form. What does not fit stays, with its problem.
 */
function useTyped<T>(p: Pick<FieldInputProps, 'onChange' | 'onProblem'>, stored: T) {
  const [typed, setTyped] = useState<{ raw: T; problem: Problem | null } | null>(null);
  const [left, setLeft] = useState(false);
  const wasWrongRef = useRef(false);
  const tell = (isWrong: boolean) => {
    if (isWrong !== wasWrongRef.current) p.onProblem?.(isWrong);
    wasWrongRef.current = isWrong;
  };
  return {
    shown: typed ? typed.raw : stored,
    error: left && typed?.problem ? problemText(typed.problem) : null,
    type: (raw: T, parsed: Parsed) => {
      const problem = 'problem' in parsed ? parsed.problem : null;
      setTyped({ raw, problem });
      setLeft(false);
      tell(problem !== null);
      if ('value' in parsed) p.onChange(parsed.value);
    },
    leave: () => {
      setLeft(true);
      if (!typed?.problem) setTyped(null);
    },
  };
}

const CHECKS = {
  iban: 'checkIban',
  mrz: 'checkMrz',
  sortcode: 'checkSortcode',
  swift: 'checkSwift',
  vin: 'checkVin',
} as const;

function checkOf({ validator }: FieldDef, value: FieldValue | null): string | null {
  if (!validator || typeof value !== 'string') return null;
  const { ok, warning } = validate(validator, value);
  return ok && warning === undefined ? null : t(CHECKS[validator]);
}

function labels({ label, help }: FieldDef) {
  return { label: registryLabel(label), ...(help && { help: registryLabel(help) }) };
}

function SingleInput(p: FieldInputProps): VNode {
  const { def, value } = p;
  const input = useTyped(p, inputText(def, value));
  const props = {
    ...labels(def),
    value: input.shown,
    error: input.error,
    onChange: (typed: string) => input.type(typed, parseInput(def, typed)),
    onBlur: input.leave,
  };
  const plain = { spellcheck: false, autocomplete: 'off' } as const;
  const { kind, sensitive } = def;
  if (kind === 'date') return <DateInput {...props} />;
  if (kind === 'multiline') return <TextArea {...props} {...(sensitive && plain)} />;
  if (kind === 'list') {
    return <TextArea {...props} rows={2} help={props.help ?? t('onePerLine')} />;
  }
  if (kind === 'email' || kind === 'url') return <TextInput {...props} {...plain} type={kind} />;
  if (kind === 'phone') return <TextInput {...props} autocomplete="off" type="tel" />;
  const isNumber = kind === 'number' || kind === 'percent';
  return (
    <TextInput
      {...props}
      autocomplete="off"
      {...(isNumber ? { inputMode: 'decimal' } : { spellcheck: !sensitive })}
    />
  );
}

function ChoiceInput(p: FieldInputProps): VNode {
  const { def, value } = p;
  const options =
    def.kind === 'boolean'
      ? [
          { value: 'yes', label: t('yes') },
          { value: 'no', label: t('no') },
        ]
      : (def.options ?? []).map((option) => ({ ...option, label: registryLabel(option.label) }));
  const choose = (chosen: string) => {
    const parsed = parseInput(def, chosen);
    if ('value' in parsed) p.onChange(parsed.value);
  };
  return (
    <Select {...labels(def)} options={options} value={inputText(def, value)} onChange={choose} />
  );
}

function CountryInput(p: {
  label: string;
  help?: string;
  value: string;
  onChange: (code: string) => void;
}): VNode {
  return (
    <Combobox
      label={p.label}
      {...(p.help && { help: p.help })}
      options={countryChoices()}
      value={p.value || null}
      onChange={(code) => p.onChange(code ?? '')}
    />
  );
}

/** Several controls under one name. `onLeave` runs when the focus leaves all of them. */
function Group(p: {
  def: FieldDef;
  class?: string | undefined;
  onLeave: () => void;
  children: ComponentChildren;
}): VNode {
  const { label, help } = labels(p.def);
  const id = useId();
  return (
    <fieldset
      class={styles.group}
      aria-describedby={help && id}
      onFocusOut={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) p.onLeave();
      }}
    >
      <legend>{label}</legend>
      <div class={p.class}>{p.children}</div>
      {help && (
        <p id={id} class={styles.help}>
          {help}
        </p>
      )}
    </fieldset>
  );
}

/** 1048.2 reads like a slip in an amount of money. */
function amountText({ amount }: Money): string {
  return decimalText(/\.\d$/.test(amount) ? `${amount}0` : amount);
}

function MoneyInput(p: FieldInputProps): VNode {
  const { def, value } = p;
  const usual = p.currency ?? regionCurrency();
  const known = value !== null && normaliseField(def, value) ? (value as Money) : null;
  const input = useTyped(p, {
    amount: known ? amountText(known) : '',
    currency: known?.currency ?? usual,
  });
  const { amount, currency } = input.shown;
  const type = (next: { amount: string; currency: string }) =>
    input.type(next, parseMoney(next.amount, next.currency));
  return (
    <Group def={def} class={styles.money} onLeave={() => amount && input.leave()}>
      <TextInput
        label={t('amount')}
        value={amount}
        error={input.error}
        autocomplete="off"
        inputMode="decimal"
        onChange={(typed) => type({ amount: typed, currency })}
      />
      <Combobox
        label={t('currency')}
        required
        options={currencyChoices()}
        value={currency}
        onChange={(chosen) => type({ amount, currency: chosen ?? usual })}
      />
    </Group>
  );
}

const NO_ADDRESS: Address = { lines: [], city: '', region: '', postcode: '', country: '' };

function AddressInput(p: FieldInputProps): VNode {
  const { def, value } = p;
  const known = value !== null && normaliseField(def, value) ? (value as Address) : NO_ADDRESS;
  const input = useTyped(p, { ...known, lines: known.lines.join('\n') });
  const { shown } = input;
  const put = (part: Partial<typeof shown>) => {
    const next = { ...shown, ...part };
    const raw = { ...next, lines: next.lines.split('\n') };
    input.type(next, { value: normaliseField(def, raw) });
  };
  return (
    <Group def={def} class={styles.address} onLeave={input.leave}>
      <div class={styles.wide}>
        <TextArea
          label={t('street')}
          rows={2}
          value={shown.lines}
          onChange={(lines) => put({ lines })}
        />
      </div>
      <TextInput label={t('city')} value={shown.city} onChange={(city) => put({ city })} />
      <TextInput label={t('region')} value={shown.region} onChange={(region) => put({ region })} />
      <TextInput
        label={t('postcode')}
        value={shown.postcode}
        onChange={(postcode) => put({ postcode })}
      />
      <CountryInput
        label={t('country')}
        value={shown.country}
        onChange={(country) => put({ country })}
      />
    </Group>
  );
}

type ShareRow = Omit<Share, 'percent'> & { percent: string };
const NOBODY: ShareRow = { name: '', percent: '' };
const PERCENT: FieldDef = { key: 'percent', label: '', kind: 'percent' };

const isWrong = ({ percent }: ShareRow) => 'problem' in parseInput(PERCENT, percent);

function SharesInput(p: FieldInputProps): VNode {
  const { def, value } = p;
  const known = value !== null && normaliseField(def, value) ? (value as Share[]) : [];
  const stored = known.map(({ percent, ...rest }): ShareRow => ({
    ...rest,
    percent: inputText(PERCENT, percent),
  }));
  const input = useTyped(p, stored);
  const rows = input.shown.length > 0 ? input.shown : [NOBODY];
  const groupRef = useRef<HTMLDivElement>(null);
  const focusRef = useRef<number | null>(null);
  useLayoutEffect(() => {
    if (focusRef.current === null) return;
    const names = groupRef.current?.querySelectorAll<HTMLElement>('input[data-name]');
    names?.[Math.min(focusRef.current, names.length - 1)]?.focus();
    focusRef.current = null;
  });
  const put = (next: ShareRow[]) => {
    const shares = next.map((row) => {
      const parsed = parseInput(PERCENT, row.percent);
      return { ...row, percent: 'value' in parsed ? parsed.value : null };
    });
    input.type(
      next,
      next.some(isWrong) ? { problem: 'notPercent' } : { value: normaliseField(def, shares) },
    );
  };
  const change = (at: number, part: Partial<ShareRow>) =>
    put(rows.map((row, i) => (i === at ? { ...row, ...part } : row)));
  return (
    <Group def={def} class={styles.shares} onLeave={input.leave}>
      <div ref={groupRef} class={styles.shares}>
        {rows.map((row, i) => (
          <div key={i} class={styles.share}>
            <TextInput
              label={t('shareName')}
              data-name
              autocomplete="off"
              value={row.name}
              onChange={(name) => change(i, { name })}
            />
            <TextInput
              label={t('percent')}
              autocomplete="off"
              inputMode="decimal"
              value={row.percent}
              error={isWrong(row) ? input.error : null}
              onChange={(percent) => change(i, { percent })}
            />
            <IconButton
              icon="close"
              label={t('removeShare', { name: row.name || t('someone') })}
              onClick={() => {
                focusRef.current = i;
                put(rows.filter((_, other) => other !== i));
              }}
            />
          </div>
        ))}
      </div>
      <Button
        variant="quiet"
        icon="add"
        onClick={() => {
          focusRef.current = rows.length;
          put([...rows, NOBODY]);
        }}
      >
        {t('addShare')}
      </Button>
    </Group>
  );
}

function PlainInput(p: FieldInputProps): VNode {
  const { def, value } = p;
  const { kind } = def;
  if (kind === 'money') return <MoneyInput {...p} />;
  if (kind === 'address') return <AddressInput {...p} />;
  if (kind === 'shares') return <SharesInput {...p} />;
  if (kind === 'select' || kind === 'boolean') return <ChoiceInput {...p} />;
  if (kind === 'country') {
    const change = (code: string) => p.onChange(code || null);
    return <CountryInput {...labels(def)} value={inputText(def, value)} onChange={change} />;
  }
  const check = checkOf(def, value);
  return (
    <div class={styles.checked}>
      <SingleInput {...p} />
      <p role="status" class={styles.check} hidden={check === null}>
        {check}
      </p>
    </div>
  );
}

/** A stored secret stays hidden until the person decides to change it. */
function SecretInput(p: FieldInputProps): VNode {
  const { value } = p;
  const [open, setOpen] = useState(false);
  const openedRef = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (open) openedRef.current?.querySelector<HTMLElement>('input, textarea, select')?.focus();
  }, [open]);
  // Emptied while it is open, it must keep the control that has the focus.
  if (open || value === null) {
    return (
      <div ref={openedRef}>
        <PlainInput {...p} />
      </div>
    );
  }
  const { label } = labels(p.def);
  return (
    <div class={styles.secret} role="group" aria-label={label}>
      <span class={styles.label}>{label}</span>
      <div class={styles.secretValue}>
        <Masked label={label} value={valueText(p.def, value)} />
        <Button variant="quiet" onClick={() => setOpen(true)} aria-label={t('change', { label })}>
          {t('changeShort')}
        </Button>
      </div>
    </div>
  );
}

/** The control for one field of the registry, whatever its kind. */
export function FieldInput(p: FieldInputProps): VNode {
  // Decided once: a secret that is being typed must not hide itself.
  const [isHidden] = useState(p.def.sensitive === true && p.value !== null);
  return isHidden ? <SecretInput {...p} /> : <PlainInput {...p} />;
}
