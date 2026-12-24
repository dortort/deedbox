export interface TokenRequest {
  scope: string;
  prompt?: '' | 'none' | 'consent' | 'select_account';
  hint?: string;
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

export function loadGis(): Promise<void> {
  throw new Error('not implemented');
}

/** Opens the popup before returning, so call it straight from a click, after loadGis. Rejects with SignInError. */
export function requestToken(r: TokenRequest): Promise<TokenResult> {
  throw new Error('not implemented');
}

/** Resolves even when the request was blocked. */
export function revokeToken(token: string): Promise<void> {
  throw new Error('not implemented');
}
