import { signal } from '@preact/signals';
import type { ReadonlySignal } from '@preact/signals';
import { formatNumber } from './format.ts';
import { PSEUDO_LOCALE, pseudo } from './pseudo.ts';

export type Message = string | { one: string; other: string };
export type Messages = Record<string, Message>;

type ParamNames<S> = S extends `${string}{${infer Name}}${infer Rest}`
  ? Name | ParamNames<Rest>
  : never;
type MessageParams<M> = M extends string
  ? ParamNames<M>
  : M extends { one: infer One; other: infer Other }
    ? 'n' | ParamNames<One> | ParamNames<Other>
    : never;
type TranslateArgs<M> = [MessageParams<M>] extends [never]
  ? []
  : [params: { [P in MessageParams<M>]: P extends 'n' ? number : string | number }];

export type Translate<M extends Messages> = <K extends keyof M & string>(
  key: K,
  ...args: TranslateArgs<M[K]>
) => string;

type PluralForms = Partial<Record<Intl.LDMLPluralRule, string>>;
type Catalog = Record<string, Record<string, string | PluralForms>>;
export type CatalogLoaders = Record<string, () => Promise<unknown>>;

const catalogs = import.meta.glob(['../**/messages.*.ts', '!../**/messages.{en,test}.ts'], {
  import: 'default',
});

const current = signal('en');
export const locale: ReadonlySignal<string> = current;

let translated: Catalog = {};
const namespaces = new Map<string, Messages>();

/** '../features/files/messages.de.ts' has the namespace 'files', '../ui/messages.de.ts' has 'ui'. */
function namespaceOf(path: string): string {
  return path.replace(/^.*\/([^/]+)\/messages\.[^/]+\.ts$/, '$1');
}

/** The languages to choose from, English first. */
export function locales(loaders: CatalogLoaders = catalogs): string[] {
  const tags = Object.keys(loaders).map((path) =>
    path.replace(/^.*\/messages\.([^/]+)\.ts$/, '$1'),
  );
  const made = import.meta.env.VITE_PSEUDO === 'on' ? [PSEUDO_LOCALE] : [];
  return ['en', ...[...new Set(tags)].toSorted(), ...made];
}

export async function setLocale(next: string, loaders: CatalogLoaders = catalogs): Promise<void> {
  const isPseudo = import.meta.env.VITE_PSEUDO === 'on' && next === PSEUDO_LOCALE;
  const found = Object.entries(loaders).filter(([path]) => path.endsWith(`/messages.${next}.ts`));
  const loaded = await Promise.all(
    found.map(async ([path, load]) => [namespaceOf(path), await load()] as const),
  );
  translated = Object.fromEntries(loaded) as Catalog;
  current.value = isPseudo || found.length > 0 ? next : 'en';
}

function choose(message: string | PluralForms, tag: string, n: unknown): string | undefined {
  if (typeof message === 'string') return message;
  return message[new Intl.PluralRules(tag).select(Number(n))] ?? message.other;
}

export function messages<const M extends Messages>(ns: string, en: M): Translate<M> {
  const known = namespaces.get(ns);
  if (known && known !== en) throw new Error(`Two message files use the namespace ${ns}`);
  namespaces.set(ns, en);

  return (key, ...args) => {
    const params: Record<string, string | number> = args[0] ?? {};
    const tag = current.value;
    const own = translated[ns]?.[key];
    const text =
      (own && choose(own, tag, params.n)) ?? choose(en[key] as Message, 'en', params.n) ?? key;
    const template = tag === PSEUDO_LOCALE ? pseudo(text) : text;
    return template.replace(/\{(\w+)\}/g, (whole, name: string) => {
      const value = params[name];
      if (value === undefined) return whole;
      return typeof value === 'number' ? formatNumber(value) : value;
    });
  };
}

/** For text that comes from the registry, so that the pseudo-locale can mark it too. */
export function registryLabel(text: string): string {
  return current.value === PSEUDO_LOCALE ? pseudo(text) : text;
}
