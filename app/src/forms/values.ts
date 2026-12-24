import { registry } from '@deedbox/registry';
import type { FieldDef, FieldKind, PageType } from '@deedbox/registry';
import { normaliseField } from '@deedbox/registry/fields.ts';
import { formatDate, formatMoney, formatNumber } from '../i18n/format.ts';
import { registryLabel } from '../i18n/messages.ts';
import { live } from '../sync/registers.ts';
import type { Address, FieldValue, Money, PageDoc, Register, Share } from '../vault/formats.ts';
import { addressLines, countryName } from './names.ts';
import { decimalText, parseDecimal } from './numbers.ts';
import { t } from './strings.ts';

function kindOf(value: FieldValue): FieldKind {
  if (typeof value === 'number') return 'number';
  if (typeof value === 'boolean') return 'boolean';
  if (typeof value === 'string') return value.includes('\n') ? 'multiline' : 'text';
  if (Array.isArray(value)) return typeof value[0] === 'object' ? 'shares' : 'list';
  return 'amount' in value ? 'money' : 'address';
}

/** The field as its value can be shown, which a change of type may have left in another kind. */
export function fitted(def: FieldDef, value: FieldValue): FieldDef {
  return normaliseField(def, value) === null ? { ...def, kind: kindOf(value) } : def;
}

const allFields = registry.categories.flatMap(({ types }) => types.flatMap(({ fields }) => fields));

/** 'policyNumber' reads as 'Policy number', for a field that only a newer build knows. */
function spelledOut(key: string): string {
  const words = key.replace(/([a-z\d])([A-Z])/g, '$1 $2').replace(/[-_.]/g, ' ');
  return words.charAt(0).toUpperCase() + words.slice(1).toLowerCase();
}

function undeclared(key: string, value: FieldValue | null): FieldDef {
  const known = allFields.filter((field) => field.key === key);
  const def = known.find((field) => value === null || normaliseField(field, value) !== null);
  const label = (def ?? known[0])?.label ?? spelledOut(key);
  const kind = value === null ? 'text' : kindOf(value);
  return def ?? { key, label, kind };
}

/** A value stays sensitive where it once was, whatever the field says that it is shown in now. */
export function covered(def: FieldDef, ...registers: (Register<unknown> | undefined)[]): FieldDef {
  const isSecret = registers.some((register) => register?.sensitive || register?.e);
  return isSecret ? { ...def, sensitive: true } : def;
}

/** The fields of its type, and those it kept from another type or from a newer build. */
export function fieldsOf(
  type: PageType | null,
  doc: Pick<PageDoc, 'fields'>,
): { declared: FieldDef[]; other: FieldDef[] } {
  const registers = live(doc.fields);
  const declared = (type?.fields ?? []).map((def) => covered(def, registers[def.key]));
  const keys = new Set(declared.map(({ key }) => key));
  const other = Object.entries(registers).flatMap(([key, register]) => {
    const { v, e } = register;
    return keys.has(key) || (v === null && !e) ? [] : [covered(undeclared(key, v), register)];
  });
  return { declared, other };
}

export function fieldLabel(key: string, type: PageType | null = null): string {
  const def = type?.fields.find((field) => field.key === key);
  return registryLabel((def ?? undeclared(key, null)).label);
}

function shareText({ name, percent }: Share): string {
  if (percent === null) return name;
  return t('share', { name, percent: percentText(percent) });
}

function percentText(value: number): string {
  return formatNumber(value / 100, { style: 'percent', maximumFractionDigits: 6 });
}

/** The parts of a value that go on lines of their own. */
export function valueLines(given: FieldDef, value: FieldValue): string[] {
  const def = fitted(given, value);
  switch (def.kind) {
    case 'date':
      return [formatDate(value as string)];
    case 'money':
      return [formatMoney(value as Money)];
    case 'number':
      return [formatNumber(value as number, { maximumFractionDigits: 20 })];
    case 'percent':
      return [percentText(value as number)];
    case 'boolean':
      return [value ? t('yes') : t('no')];
    case 'select': {
      const label = def.options?.find((option) => option.value === value)?.label;
      return [registryLabel(label ?? (value as string))];
    }
    case 'country':
      return [countryName(value as string)];
    case 'address':
      return addressLines(value as Address);
    case 'list':
      return value as string[];
    case 'shares':
      return (value as Share[]).map(shareText);
    case 'multiline':
      return (value as string).split('\n');
    case 'text':
    case 'phone':
    case 'email':
    case 'url':
      return [value as string];
  }
}

export function valueText(def: FieldDef, value: FieldValue): string {
  return valueLines(def, value).join(fitted(def, value).kind === 'multiline' ? '\n' : ', ');
}

/** What the control of a field with a single text shows. */
export function inputText(def: FieldDef, value: FieldValue | null): string {
  if (value === null || normaliseField(def, value) === null) return '';
  if (typeof value === 'number') return decimalText(value);
  if (typeof value === 'boolean') return value ? 'yes' : 'no';
  if (Array.isArray(value)) return (value as string[]).join('\n');
  return value as string;
}

export type Problem = 'notNumber' | 'notPercent' | 'notEmail' | 'notUrl' | 'notValue';
export type Parsed = { value: FieldValue | null } | { problem: Problem };

const PROBLEMS: Partial<Record<FieldKind, Problem>> = {
  number: 'notNumber',
  percent: 'notPercent',
  email: 'notEmail',
  url: 'notUrl',
};

export function parseInput(def: FieldDef, typed: string): Parsed {
  if (!typed.trim()) return { value: null };
  const problem = { problem: PROBLEMS[def.kind] ?? 'notValue' };
  const readers: Partial<Record<FieldKind, () => unknown>> = {
    number: () => parseDecimal(typed),
    percent: () => parseDecimal(typed.replace('%', '')),
    boolean: () => typed === 'yes',
    list: () => typed.split('\n'),
  };
  const read = readers[def.kind];
  const value = normaliseField(def, read ? read() : typed);
  return value === null ? problem : { value };
}

export function parseMoney(typed: string, currency: string): Parsed {
  if (!typed.trim()) return { value: null };
  const amount = parseDecimal(typed);
  return amount === null ? { problem: 'notNumber' } : { value: { amount, currency } };
}
