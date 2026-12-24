export interface Config {
  clientId: string;
  apiKey: string;
  appId: string;
  driveScope: 'drive.file' | 'drive';
  calendar: boolean;
  gmailImport: boolean;
  extensionId: string;
  aiEndpoint: string | null;
  version: string;
  pseudo: boolean;
  has(capability: 'drive'): boolean;
}

function oneOf<T extends string>(
  name: string,
  value: string | undefined,
  allowed: readonly [T, ...T[]],
): T {
  if (!value) return allowed[0];
  const match = allowed.find((option) => option === value);
  if (!match) throw new Error(`${name} must be one of ${allowed.join(', ')}`);
  return match;
}

/** The first allowed value of each switch is its default. */
export function readConfig(env: Partial<ImportMetaEnv>): Config {
  const driveScope = oneOf('VITE_DRIVE_SCOPE', env.VITE_DRIVE_SCOPE, ['drive.file', 'drive']);
  return Object.freeze({
    clientId: env.VITE_GOOGLE_CLIENT_ID || 'placeholder.apps.googleusercontent.com',
    apiKey: env.VITE_GOOGLE_API_KEY || 'placeholder',
    appId: env.VITE_GOOGLE_APP_ID || 'placeholder',
    driveScope,
    calendar: oneOf('VITE_CALENDAR', env.VITE_CALENDAR, ['on', 'off']) === 'on',
    gmailImport: oneOf('VITE_GMAIL_IMPORT', env.VITE_GMAIL_IMPORT, ['off', 'on']) === 'on',
    extensionId: env.VITE_EXTENSION_ID || '',
    aiEndpoint: env.VITE_AI_ENDPOINT || null,
    version: env.VITE_VERSION || 'dev',
    pseudo: oneOf('VITE_PSEUDO', env.VITE_PSEUDO, ['off', 'on']) === 'on',
    has: (capability: 'drive') => driveScope === capability,
  });
}

export const config: Config = readConfig(import.meta.env);
