import { signal } from '@preact/signals';
import type { ReadonlySignal } from '@preact/signals';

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

export const locale: ReadonlySignal<string> = signal('en');

export function setLocale(next: string): Promise<void> {
  throw new Error('not implemented');
}

export function messages<const M extends Messages>(ns: string, en: M): Translate<M> {
  throw new Error('not implemented');
}

/** For text that comes from the registry, so that the pseudo-locale can mark it too. */
export function registryLabel(text: string): string {
  throw new Error('not implemented');
}
