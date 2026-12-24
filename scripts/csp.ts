import { aiHosts } from '../app/src/ai/hosts.ts';

export interface PolicyOptions {
  /** `GMAIL_HOST` where the build includes the import from Gmail. */
  gmailHost: string | null;
  aiEndpoint: string | null;
}

type Directives = Record<string, readonly string[]>;

export const GMAIL_HOST = 'https://gmail.googleapis.com';

const GOOGLE_CONNECT = [
  'https://www.googleapis.com',
  'https://oauth2.googleapis.com/revoke',
  'https://accounts.google.com/gsi/',
];

function serialise(directives: Directives): string {
  return Object.entries(directives)
    .map(([name, sources]) => [name, ...sources].join(' '))
    .join('; ');
}

function googleHosts({ gmailHost }: PolicyOptions): string[] {
  return gmailHost ? [...GOOGLE_CONNECT, gmailHost] : GOOGLE_CONNECT;
}

function customHosts({ aiEndpoint }: PolicyOptions): string[] {
  return aiEndpoint ? [new URL(aiEndpoint).origin] : [];
}

function appDirectives(o: PolicyOptions, importMapHash: string): Directives {
  const ai = Object.values(aiHosts).flat();
  return {
    'default-src': ["'none'"],
    'base-uri': ["'none'"],
    'form-action': ["'none'"],
    'script-src': [
      "'self'",
      "'wasm-unsafe-eval'",
      'https://accounts.google.com/gsi/client',
      'https://apis.google.com/js/api.js',
      'https://apis.google.com/_/scs/',
      `'${importMapHash}'`,
    ],
    'style-src': ["'self'"],
    'font-src': ["'self'", 'blob:'],
    'manifest-src': ["'self'"],
    'worker-src': ["'self'", 'blob:'],
    'img-src': ["'self'", 'blob:', 'data:', 'https://lh3.googleusercontent.com'],
    'connect-src': ["'self'", ...new Set([...googleHosts(o), ...ai, ...customHosts(o)])],
    'frame-src': ['https://accounts.google.com/gsi/', 'https://docs.google.com'],
  };
}

/** The policy of `/app/`. */
export function appPolicy(o: PolicyOptions, importMapHash: string): string {
  return serialise(appDirectives(o, importMapHash));
}

/** The second policy the app adds at start: AI hosts stay closed unless their provider is on. */
export function narrowedPolicy(o: PolicyOptions, provider: string | null): string {
  const open =
    provider === 'custom'
      ? customHosts(o)
      : (Object.entries(aiHosts).find(([id]) => id === provider)?.[1] ?? []);
  return serialise({ 'connect-src': ["'self'", ...googleHosts(o), ...open] });
}

/** The policy of every page outside `/app/`. An offline page may not connect at all. */
export function sitePolicy(o: { offline?: boolean } = {}): string {
  return serialise({
    'default-src': ["'none'"],
    'script-src': ["'self'"],
    'style-src': ["'self'"],
    'img-src': ["'self'"],
    'font-src': ["'self'"],
    'connect-src': [o.offline ? "'none'" : "'self'"],
    'manifest-src': ["'self'"],
    'base-uri': ["'none'"],
    'form-action': ["'none'"],
  });
}

/** Every host the app may reach, for comparison with the privacy page. */
export function policyHosts(o: PolicyOptions): string[] {
  const sources = Object.values(appDirectives(o, '')).flat();
  const hosts = sources
    .filter((source) => source.startsWith('https://'))
    .map((source) => source.slice('https://'.length).split('/')[0] ?? '');
  return [...new Set(hosts)].toSorted();
}
