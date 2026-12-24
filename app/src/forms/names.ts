import { COUNTRIES } from '@deedbox/registry/countries.ts';
import { locale, registryLabel } from '../i18n/messages.ts';
import type { Address } from '../vault/formats.ts';

function namesOf(type: 'region' | 'currency'): Intl.DisplayNames {
  return new Intl.DisplayNames([locale.value, 'en'], { type });
}

export function countryName(code: string): string {
  // Anything else makes the browser throw.
  if (!/^[A-Z]{2}$/.test(code)) return code;
  return registryLabel(namesOf('region').of(code) ?? code);
}

interface Choice {
  value: string;
  label: string;
  hint?: string;
}

const sorted = (choices: Choice[]) =>
  choices.toSorted((a, b) => a.label.localeCompare(b.label, locale.value));

/** The names of each language are looked up once: every form with an address asks for them. */
const countries = new Map<string, Choice[]>();
const currencies = new Map<string, Choice[]>();

function once(cache: Map<string, Choice[]>, make: () => Choice[]): Choice[] {
  const known = cache.get(locale.value);
  if (known) return known;
  const made = sorted(make());
  cache.set(locale.value, made);
  return made;
}

export function countryChoices(): Choice[] {
  return once(countries, () =>
    COUNTRIES.map((code) => ({ value: code, label: countryName(code) })),
  );
}

export function currencyChoices(): Choice[] {
  return once(currencies, () => {
    const names = namesOf('currency');
    return Intl.supportedValuesOf('currency').map((code) => ({
      value: code,
      label: registryLabel(code),
      hint: registryLabel(names.of(code) ?? code),
    }));
  });
}

/** Countries whose addresses give the town a line of its own above the postcode. */
const POSTCODE_LAST = ['GB', 'IE', 'IM', 'JE', 'GG', 'ZA', 'KE'];
/** Countries that write the town first, and the region and postcode after it. */
const TOWN_FIRST = ['US', 'CA', 'AU', 'NZ', 'IN', 'PR', 'GU', 'VI', 'BR', 'TW', 'TH', 'ID', 'SA'];

const join = (parts: string[], by: string) => parts.filter(Boolean).join(by);

/** In the order of an envelope in that country. */
export function addressLines(a: Address): string[] {
  const { lines, city, region, postcode, country } = a;
  const last = POSTCODE_LAST.includes(country)
    ? [city, region, postcode]
    : TOWN_FIRST.includes(country) || country === ''
      ? [join([city, join([region, postcode], ' ')], ', ')]
      : [join([postcode, city], ' '), region];
  return [...lines, ...last, country && countryName(country)].filter(Boolean);
}
