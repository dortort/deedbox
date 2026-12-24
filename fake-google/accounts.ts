import { createHash, randomBytes } from 'node:crypto';
import { scopeUrl, type Caller, type User } from './call.ts';
import type { People } from './drive.ts';
import { ApiError } from './errors.ts';

interface Token {
  user: User;
  app: string;
  scopes: ReadonlySet<string>;
  expires: number;
}

const COOKIE = 'FAKE_ACCOUNTS';
export const TOKEN_LIFE = 3599;

/** People, the scopes they agreed to, and access tokens. */
export class Accounts implements People {
  now: () => number;
  #users = new Map<string, User>();
  #tokens = new Map<string, Token>();
  #consents = new Map<string, Set<string>>();

  constructor(now: () => number) {
    this.now = now;
  }

  get all(): User[] {
    return [...this.#users.values()];
  }

  add(user: User): void {
    this.#users.set(user.email, user);
  }

  byEmail(email: string): User | undefined {
    return this.#users.get(email.toLowerCase());
  }

  byId(permissionId: string): User | undefined {
    return this.all.find((u) => u.permissionId === permissionId);
  }

  idOf(email: string): string {
    const hash = createHash('sha256').update(email.toLowerCase()).digest('hex');
    return BigInt(`0x${hash}`).toString().slice(0, 20);
  }

  consent(user: User, app: string): Set<string> {
    const key = `${user.permissionId} ${app}`;
    const scopes = this.#consents.get(key) ?? new Set();
    this.#consents.set(key, scopes);
    return scopes;
  }

  issue(user: User, app: string, scopes: Iterable<string>, ttlSeconds = TOKEN_LIFE): string {
    const token = `ya29.${randomBytes(32).toString('base64url')}`;
    this.#tokens.set(token, {
      user,
      app,
      scopes: new Set([...scopes].map(scopeUrl)),
      expires: this.now() + ttlSeconds * 1000,
    });
    return token;
  }

  expire(user: User): void {
    for (const [token, { user: holder }] of this.#tokens) {
      if (holder.permissionId === user.permissionId) this.#tokens.delete(token);
    }
  }

  #valid(token: string): Token | null {
    const found = this.#tokens.get(token);
    return found && found.expires > this.now() ? found : null;
  }

  /** Null when the request carries neither a token nor an API key. */
  caller(request: Request, url: URL): Caller | null {
    const header = request.headers.get('authorization');
    if (header !== null) {
      const token = this.#valid(header.replace(/^Bearer /, ''));
      if (token) return token;
      throw new ApiError(401, 'authError', 'Invalid Credentials', {
        location: 'Authorization',
        locationType: 'header',
      });
    }
    return url.searchParams.has('key') ? { user: null, app: '', scopes: new Set() } : null;
  }

  user(token: string): User | null {
    return this.#valid(token)?.user ?? null;
  }

  app(token: string): string | null {
    return this.#valid(token)?.app ?? null;
  }

  /**
   * Ends every token and scope the person gave this app. File grants and app data stay, because
   * Google does not say that they go.
   */
  revoke(token: string): boolean {
    const found = this.#valid(token);
    if (!found) return false;
    for (const [other, t] of this.#tokens) {
      if (t.user.permissionId === found.user.permissionId && t.app === found.app) {
        this.#tokens.delete(other);
      }
    }
    this.#consents.delete(`${found.user.permissionId} ${found.app}`);
    return true;
  }

  /** Accounts signed in to Google in this browser, the latest first. */
  signedIn(request: Request): User[] {
    const cookie = new RegExp(`${COOKIE}=([\\d.]*)`).exec(request.headers.get('cookie') ?? '');
    return (cookie?.[1] ?? '').split('.').flatMap((id) => this.byId(id) ?? []);
  }

  signInCookie(request: Request, user: User): string {
    const others = this.signedIn(request).filter((u) => u.permissionId !== user.permissionId);
    const ids = [user, ...others].map((u) => u.permissionId).join('.');
    return `${COOKIE}=${ids}; Domain=google.com; Path=/; Secure; SameSite=None`;
  }
}
