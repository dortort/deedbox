import { join } from 'node:path';
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import type { Plugin } from 'vite';
import { appPolicy } from './csp.ts';
import { policyOptions } from './env.ts';
import { readText, sri } from './lib.ts';

const TAG = /<(?:script|link)\b[^>]*>/g;
const CHARSET = /<meta charset="utf-8"\s*\/?>/i;

/** Adds `integrity` to every script and stylesheet tag. `bytes` returns the file behind a URL. */
export function addIntegrity(html: string, bytes: (url: string) => Uint8Array): string {
  return html.replaceAll(TAG, (tag) => {
    const url =
      /^<script\b[^>]*\bsrc="([^"]+)"/.exec(tag)?.[1] ??
      (/\brel="(?:stylesheet|modulepreload)"/.test(tag)
        ? /\bhref="([^"]+)"/.exec(tag)?.[1]
        : undefined);
    return url ? tag.replace(/\s*\/?>$/, ` integrity="${sri(bytes(url))}">`) : tag;
  });
}

/** Puts tags straight after the charset, so that the policy covers everything that follows it. */
export function insertAfterCharset(html: string, tags: string): string {
  if (!CHARSET.test(html)) throw new Error('the page has no <meta charset="utf-8">');
  return html.replace(CHARSET, (charset) => charset + tags);
}

export function policyTag(policy: string): string {
  return `<meta http-equiv="Content-Security-Policy" content="${policy}">`;
}

/** Writes the policy, the integrity attributes and the import map that covers lazy chunks. */
export function secureApp(): Plugin {
  const base = '/app/';
  return {
    name: 'deedbox:secure-app',
    apply: 'build',
    writeBundle({ dir }) {
      if (!dir) throw new Error('the app must be built into a directory');
      const file = (url: string) => readFileSync(join(dir, url.slice(base.length)));
      const chunks = readdirSync(join(dir, 'assets'))
        .filter((name) => name.endsWith('.js'))
        .toSorted()
        .map((name) => `${base}assets/${name}`);
      const map = JSON.stringify({
        integrity: Object.fromEntries(chunks.map((url) => [url, sri(file(url))])),
      });
      const html = insertAfterCharset(
        addIntegrity(readText(dir, 'index.html'), file),
        `${policyTag(appPolicy(policyOptions(), sri(map)))}<script type="importmap">${map}</script>`,
      );
      writeFileSync(join(dir, 'index.html'), html);
    },
  };
}
