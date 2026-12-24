import { formatNumber } from '../i18n/format.ts';

function decimalSeparator(): string {
  return /1(\D)5/.exec(formatNumber(1.5))?.[1] ?? '.';
}

function groupSeparator(): string {
  return /(\D)567/.exec(formatNumber(1_234_567))?.[1] ?? ',';
}

/**
 * A number as people write it in their language, as a plain decimal. Null when it is not one: a
 * separator in an unusual place is refused, because 1.250 and 1,250 can each mean two things.
 */
export function parseDecimal(typed: string): string | null {
  const text = typed.replace(/[\s'’]|\p{Sc}/gu, '').replace('−', '-');
  const [group, decimal] = [`[${groupSeparator()}]`, `[${decimalSeparator()}]`];
  const shape = new RegExp(
    `^([+-]?)(\\d{1,3}(?:${group}\\d{2,3})*${group}\\d{3}|\\d*)(?:${decimal}(\\d*))?$`,
  );
  const [, sign = '', whole = '', fraction = ''] = shape.exec(text) ?? [];
  if (!whole && !fraction) return null;
  const digits = whole.replace(/\D/g, '') || '0';
  return `${sign === '-' ? '-' : ''}${digits}${fraction && `.${fraction}`}`;
}

/** A stored number as it is edited: with the separator of the language, and without groups. */
export function decimalText(value: string | number): string {
  return String(value).replace('.', decimalSeparator());
}

export function exampleNumber(): string {
  return formatNumber(1250.5, { minimumFractionDigits: 2 });
}
