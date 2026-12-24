import { aiHosts } from '../ai/hosts.ts';

export const GOOGLE_CONNECT = [
  'https://www.googleapis.com',
  'https://oauth2.googleapis.com/revoke',
  'https://accounts.google.com/gsi/',
] as const;
export const GMAIL_CONNECT = 'https://gmail.googleapis.com';

/**
 * A second policy on top of the one in the page: only the provider this person uses can be reached.
 * It is read from local storage, because it must be in place before anything else runs.
 */
export function narrowedPolicy(
  provider: string | null,
  o: { gmail: boolean; aiEndpoint: string | null },
  hosts: Readonly<Partial<Record<string, readonly string[]>>> = aiHosts,
): string {
  const own = provider !== null && Object.hasOwn(hosts, provider) ? (hosts[provider] ?? []) : [];
  const custom = provider === 'custom' && o.aiEndpoint ? [new URL(o.aiEndpoint).origin] : [];
  const gmail = o.gmail ? [GMAIL_CONNECT] : [];
  return ['connect-src', "'self'", ...GOOGLE_CONNECT, ...gmail, ...own, ...custom].join(' ');
}
