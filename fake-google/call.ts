import type { FakeUser } from './index.ts';
import { ApiError, UnmodelledError } from './errors.ts';
import type { JsonObject } from './schema.ts';

export interface User extends FakeUser {
  name: string;
}

export interface Caller {
  /** Null for a request with an API key and no token. */
  user: User | null;
  /** The Cloud project. File grants, tags and app data belong to one. */
  app: string;
  scopes: ReadonlySet<string>;
}

export interface Media {
  type: string;
  bytes: Uint8Array<ArrayBuffer>;
}

export interface Call {
  caller: Caller;
  path: Record<string, string>;
  query: URLSearchParams;
  body: JsonObject;
  headers: Headers;
}

/** A JSON resource, a finished response, or null for an empty 204. */
export type Answer = JsonObject | Response | null;

/** The Cloud project of the build under test. */
export const DEFAULT_APP = 'deedbox';

const SCOPE_PREFIX = 'https://www.googleapis.com/auth/';

export const scopeUrl = (scope: string) =>
  scope.startsWith('https:') ? scope : SCOPE_PREFIX + scope;

export const hasScope = (caller: Caller, scope: string) => caller.scopes.has(scopeUrl(scope));

export const signedIn = (caller: Caller): User => {
  if (caller.user) return caller.user;
  throw new ApiError(401, 'required', 'Login Required.', {
    location: 'Authorization',
    locationType: 'header',
  });
};

export const flag = (call: Call, name: string, otherwise = false) => {
  const value = call.query.get(name);
  return value === null ? otherwise : value === 'true';
};

/** Lists hand out opaque tokens for a snapshot, and refuse a token used with another query. */
export class Pager {
  #snapshots = new Map<string, { key: string; rest: string[] }>();
  #issued = 0;

  page(
    call: Call,
    limits: { standard: number; max: number; param?: string },
    ids: () => string[],
  ): { ids: string[]; next: string | null } {
    const param = limits.param ?? 'pageSize';
    const asked = Number(call.query.get(param) ?? limits.standard);
    if (asked < 1) {
      throw new ApiError(400, 'invalidParameter', `Invalid value '${asked}' for ${param}.`, {
        location: param,
        locationType: 'parameter',
      });
    }
    const size = Math.min(asked, limits.max);
    const key = JSON.stringify([
      call.path,
      [...call.query]
        .filter(([name]) => !['pageToken', 'fields', param].includes(name))
        .map((pair) => pair.join('='))
        .toSorted((a, b) => a.localeCompare(b)),
    ]);
    const token = call.query.get('pageToken');
    const snapshot = token === null ? { key, rest: ids() } : this.#snapshots.get(token);
    if (snapshot?.key !== key) {
      throw new ApiError(400, 'invalid', 'Invalid Value', {
        location: 'pageToken',
        locationType: 'parameter',
      });
    }
    const rest = snapshot.rest.slice(size);
    if (rest.length === 0) return { ids: snapshot.rest, next: null };
    const next = `~!!~page${(this.#issued += 1)}`;
    this.#snapshots.set(next, { key, rest });
    return { ids: snapshot.rest.slice(0, size), next };
  }
}

export const unmodelled = (what: string): never => {
  throw new UnmodelledError(what);
};
