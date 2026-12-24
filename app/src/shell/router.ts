import { signal } from '@preact/signals';
import type { ReadonlySignal } from '@preact/signals';
import type { ComponentChildren, VNode } from 'preact';
import type { RouteDef } from '../feature.ts';

export interface CurrentRoute {
  /** Without the query, for example '/p/123'. */
  path: string;
  /** Null when no feature has this path. */
  def: RouteDef | null;
  params: Record<string, string>;
  query: URLSearchParams;
}

export const route: ReadonlySignal<CurrentRoute> = signal({
  path: '/',
  def: null,
  params: {},
  query: new URLSearchParams(),
});

export function matchRoute(
  defs: readonly RouteDef[],
  path: string,
): { def: RouteDef; params: Record<string, string> } | null {
  throw new Error('not implemented');
}

export function navigate(path: string, o?: { replace?: boolean }): void {
  throw new Error('not implemented');
}

export function Link(p: { href: string; class?: string; children: ComponentChildren }): VNode {
  throw new Error('not implemented');
}
