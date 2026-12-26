import { join } from 'node:path';
import { loadEnv } from 'vite';
import { extensionId } from '../extension/manifest.ts';
import { GMAIL_HOST } from './csp.ts';
import type { PolicyOptions } from './csp.ts';
import { git, readText, root } from './lib.ts';

/** Plainly not the publisher's, so a leak of the publisher's IDs into a self-hosted build shows. */
export const FULL_BUILD: Readonly<Record<string, string>> = {
  VITE_GOOGLE_CLIENT_ID: 'selfhosted-client.apps.googleusercontent.com',
  VITE_GOOGLE_API_KEY: 'selfhosted-api-key',
  VITE_GOOGLE_APP_ID: 'selfhosted-app-id',
  VITE_DRIVE_SCOPE: 'drive',
  VITE_CALENDAR: 'on',
  VITE_GMAIL_IMPORT: 'on',
  VITE_AI_ENDPOINT: 'https://ai.selfhosted.example/v1',
  VITE_PSEUDO: 'on',
};

/** The bundler drops code behind a switch only when it has a value, so defaults are written out. */
export function applyEnv(overrides: Readonly<Record<string, string>> = {}): void {
  const given = Object.entries(loadEnv('production', join(root, 'app'), 'VITE_')).filter(
    ([, value]) => value !== '',
  );
  Object.assign(
    process.env,
    { VITE_CALENDAR: 'on', VITE_GMAIL_IMPORT: 'off', VITE_PSEUDO: 'off' },
    Object.fromEntries(given),
    overrides,
  );
  process.env['VITE_EXTENSION_ID'] ||= extensionId(readText(root, 'extension/key.pub'));
  process.env['VITE_VERSION'] ||= git('describe', '--tags', '--always', '--match', 'v*');
}

export function policyOptions(): PolicyOptions {
  return {
    gmailHost: process.env['VITE_GMAIL_IMPORT'] === 'on' ? GMAIL_HOST : null,
    aiEndpoint: process.env['VITE_AI_ENDPOINT'] || null,
  };
}
