import type { Json } from '../core/json.ts';
import type { Register } from '../vault/formats.ts';

export function merge(a: Json | undefined, b: Json | undefined): Json | undefined {
  throw new Error('not implemented');
}

export function live<T>(map: Record<string, Register<T>>): Record<string, Register<T>> {
  throw new Error('not implemented');
}
