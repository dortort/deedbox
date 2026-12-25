import { config } from '../config.ts';
import { SignInError } from '../core/errors.ts';
import { loadScript } from './script.ts';

export interface TokenRequest {
  scope: string;
  prompt?: '' | 'none' | 'consent' | 'select_account';
  hint?: string;
  /** Leaves out what this account has allowed before, so that the token can do this and no more. */
  only?: true;
}

export interface TokenResult {
  token: string;
  expiresIn: number;
  scopes: string[];
}

export interface Gis {
  loadGis(): Promise<void>;
  requestToken(r: TokenRequest): Promise<TokenResult>;
  revokeToken(token: string): Promise<void>;
}

interface TokenResponse {
  access_token?: string;
  expires_in?: number | string;
  scope?: string;
  error?: string;
}

interface OAuth2 {
  initTokenClient(o: {
    client_id: string;
    scope: string;
    prompt?: string;
    login_hint?: string;
    include_granted_scopes?: boolean;
    callback(r: TokenResponse): void;
    error_callback(e: { type: string }): void;
  }): { requestAccessToken(): void };
  revoke(token: string, done: () => void): void;
}

declare global {
  interface Window {
    google?: { accounts?: { oauth2: OAuth2 } };
  }
}

export function loadGis(): Promise<void> {
  return loadScript('https://accounts.google.com/gsi/client');
}

function oauth2(): OAuth2 {
  const api = window.google?.accounts?.oauth2;
  if (!api) throw new SignInError('failed', 'Google sign-in is not loaded');
  return api;
}

const POPUP_ERRORS: Record<string, SignInError['kind']> = {
  popup_failed_to_open: 'popup-blocked',
  popup_closed: 'cancelled',
};

/** Opens the popup before returning, so call it straight from a click, after loadGis. Rejects with SignInError. */
export function requestToken(r: TokenRequest): Promise<TokenResult> {
  return new Promise((resolve, reject) => {
    const client = oauth2().initTokenClient({
      client_id: config.clientId,
      scope: r.scope,
      ...(r.prompt !== undefined && { prompt: r.prompt }),
      ...(r.hint !== undefined && { login_hint: r.hint }),
      ...(r.only && { include_granted_scopes: false }),
      callback({ access_token, expires_in, scope, error }) {
        if (!access_token) {
          return reject(new SignInError(error === 'access_denied' ? 'cancelled' : 'failed', error));
        }
        resolve({
          token: access_token,
          expiresIn: Number(expires_in),
          scopes: (scope ?? '').split(' ').filter(Boolean),
        });
      },
      error_callback: ({ type }) => reject(new SignInError(POPUP_ERRORS[type] ?? 'failed', type)),
    });
    client.requestAccessToken();
  });
}

/** Resolves even when the request was blocked. */
export async function revokeToken(token: string): Promise<void> {
  await loadGis();
  await new Promise<void>((resolve) => oauth2().revoke(token, resolve));
}
