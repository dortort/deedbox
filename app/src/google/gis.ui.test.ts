import { afterEach, expect, it, vi } from 'vitest';
import { requestToken } from './gis.ts';

afterEach(() => {
  delete window.google;
});

it.each([
  ['with what was allowed before', {}, undefined],
  ['with this permission alone', { only: true as const }, false],
])('asks for a token %s', async (_, o, granted) => {
  const initTokenClient = vi.fn(({ callback }) => ({
    requestAccessToken: () => callback({ access_token: 't', expires_in: 60, scope: 'a' }),
  }));
  const accounts = { oauth2: { initTokenClient, revoke: () => {} } };
  window.google = { accounts } as unknown as typeof window.google & object;
  const result = await requestToken({ scope: 'a', ...o });
  expect(result).toEqual({ token: 't', expiresIn: 60, scopes: ['a'] });
  expect(initTokenClient.mock.calls[0]?.[0].include_granted_scopes).toBe(granted);
});
