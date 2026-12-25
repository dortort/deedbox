import { afterEach, expect, it, vi } from 'vitest';
import { FULL_BUILD, applyEnv, policyOptions } from './env.ts';

afterEach(() => vi.unstubAllEnvs());

function clear(): void {
  for (const name of [...Object.keys(FULL_BUILD), 'VITE_EXTENSION_ID', 'VITE_VERSION'])
    vi.stubEnv(name, '');
}

it('treats an unset repository variable, which arrives as an empty string, as the default', () => {
  clear();
  applyEnv();
  expect(process.env['VITE_CALENDAR']).toBe('on');
  expect(process.env['VITE_GMAIL_IMPORT']).toBe('off');
  expect(process.env['VITE_VERSION']).toMatch(/\w/);
  expect(process.env['VITE_EXTENSION_ID']).toMatch(/^[a-p]{32}$/);
  expect(policyOptions()).toEqual({ gmailHost: null, aiEndpoint: null });
});

it('keeps values that are set, and lets the full build replace them', () => {
  clear();
  vi.stubEnv('VITE_CALENDAR', 'off');
  vi.stubEnv('VITE_GOOGLE_API_KEY', 'publisher');
  applyEnv();
  expect(process.env['VITE_CALENDAR']).toBe('off');
  applyEnv(FULL_BUILD);
  expect(process.env['VITE_CALENDAR']).toBe('on');
  expect(process.env['VITE_GOOGLE_API_KEY']).toBe('selfhosted-api-key');
  expect(policyOptions()).toEqual({
    gmailHost: 'https://gmail.googleapis.com',
    aiEndpoint: 'https://ai.selfhosted.example/v1',
  });
});
