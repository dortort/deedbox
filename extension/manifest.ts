import { createHash } from 'node:crypto';
import en from './messages.en.ts';
import { APP_ORIGIN, DOWNLOADS } from './origins.ts';

export const ICON_SIZES = [16, 32, 48, 128] as const;

/** The key as the manifest and the store write it: the PEM file without its first and last line. */
export function keyOf(pem: string): string {
  return pem.replaceAll(/-----[^-]+-----|\s/g, '');
}

/** Chrome derives the ID from the public key: the first half of its hash, in the letters a to p. */
export function extensionId(pem: string): string {
  const hash = createHash('sha256')
    .update(Buffer.from(keyOf(pem), 'base64'))
    .digest('hex');
  return hash
    .slice(0, 32)
    .replaceAll(/./g, (digit) => String.fromCharCode('a'.charCodeAt(0) + parseInt(digit, 16)));
}

/** Chrome accepts only numbers, and not only zeros. What `git describe` says goes beside it. */
export function versionOf(described: string): { version: string; version_name: string } {
  const [, version = '0.0.1'] = /^v(\d+\.\d+\.\d+)/.exec(described) ?? [];
  return { version, version_name: described };
}

export function manifest(pem: string, described: string): object {
  const icons = Object.fromEntries(ICON_SIZES.map((size) => [size, `icons/${size}.png`]));
  return {
    manifest_version: 3,
    ...versionOf(described),
    name: en.name,
    description: en.description,
    key: keyOf(pem),
    minimum_chrome_version: '123',
    icons,
    action: { default_popup: 'popup.html', default_title: en.name },
    background: { service_worker: 'background.js', type: 'module' },
    permissions: ['activeTab', 'scripting'],
    optional_host_permissions: [DOWNLOADS],
    externally_connectable: { matches: [`${APP_ORIGIN}/*`] },
  };
}
