import { signal } from '@preact/signals';
import type { ReadonlySignal } from '@preact/signals';
import { h } from 'preact';
import type { AnchorHTMLAttributes, ComponentChildren, VNode } from 'preact';
import type { RouteDef } from '../feature.ts';

export interface CurrentRoute {
  /** Without the query, for example '/p/123'. */
  path: string;
  /** Null when no feature has this path. */
  def: RouteDef | null;
  params: Record<string, string>;
  query: URLSearchParams;
}

const current = signal<CurrentRoute>({
  path: '/',
  def: null,
  params: {},
  query: new URLSearchParams(),
});
export const route: ReadonlySignal<CurrentRoute> = current;

function segmentsOf(path: string): string[] {
  return path.split('/').filter(Boolean);
}

function decoded(segment: string): string | null {
  try {
    return decodeURIComponent(segment);
  } catch {
    return null;
  }
}

function paramsOf(pattern: string[], segments: string[]): Record<string, string> | null {
  if (pattern.length !== segments.length) return null;
  const params: Record<string, string> = {};
  for (const [i, part] of pattern.entries()) {
    const value = decoded(segments[i] ?? '');
    if (value === null) return null;
    if (part.startsWith(':')) params[part.slice(1)] = value;
    else if (part !== value) return null;
  }
  return params;
}

export function matchRoute(
  defs: readonly RouteDef[],
  path: string,
): { def: RouteDef; params: Record<string, string> } | null {
  const segments = segmentsOf(path);
  // 0 sorts before 1, so at the first difference the literal segment wins.
  const rank = (def: RouteDef) =>
    segmentsOf(def.path)
      .map((part) => (part.startsWith(':') ? 1 : 0))
      .join('');
  const matches = defs.flatMap((def) => {
    const params = paramsOf(segmentsOf(def.path), segments);
    return params ? [{ def, params, rank: rank(def) }] : [];
  });
  const best = matches.toSorted((a, b) => (a.rank < b.rank ? -1 : 1))[0];
  return best ? { def: best.def, params: best.params } : null;
}

let routes: readonly RouteDef[] = [];

function read(): void {
  const [path = '', query = ''] = location.hash.slice(1).split(/\?(.*)/s);
  const clean = `/${segmentsOf(path).join('/')}`;
  const match = matchRoute(routes, clean);
  current.value = {
    path: clean,
    def: match?.def ?? null,
    params: match?.params ?? {},
    query: new URLSearchParams(query),
  };
}

/** Follows the address from now on. The result stops that. */
export function startRouter(defs: readonly RouteDef[]): () => void {
  routes = defs;
  read();
  addEventListener('hashchange', read);
  addEventListener('popstate', read);
  return () => {
    removeEventListener('hashchange', read);
    removeEventListener('popstate', read);
  };
}

export function navigate(path: string, o: { replace?: boolean } = {}): void {
  const hash = `#${path}`;
  if (o.replace) history.replaceState(null, '', hash);
  else if (location.hash !== hash) history.pushState(null, '', hash);
  read();
}

export interface LinkProps extends Omit<AnchorHTMLAttributes, 'href' | 'role'> {
  /** An address inside the app, for example '/p/123'. */
  href: string;
  children: ComponentChildren;
}

export function Link({ href, ...rest }: LinkProps): VNode {
  return h('a', { ...(rest as object), href: `#${href}` });
}
