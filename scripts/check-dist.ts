import { existsSync, readFileSync, statSync } from 'node:fs';
import { join, posix } from 'node:path';
import { appPolicy, policyHosts, sitePolicy } from './csp.ts';
import type { PolicyOptions } from './csp.ts';
import { FULL_BUILD, applyEnv, policyOptions } from './env.ts';
import { readText, report, root, sri, walk } from './lib.ts';

const ORIGIN = 'https://deedbox.invalid';
const SCOPE = /https:\/\/www\.googleapis\.com\/auth\/[a-z][a-z._]*[a-z]/g;
// The app joins the common prefix to these at run time, so the bundle holds only the short names.
const SHORT_SCOPE = /(?<=["'`}/ ])(?:drive|calendar|gmail)(?:\.[a-z]+)+(?=["'` ])/g;
const APP_PAGE = 'app/index.html';
const LICENCE_FILE = /\/(licen[cs]e|ofl)[^/]*$/i;

export interface Expected extends PolicyOptions {
  /** Whether Calendar reminders are offered. When off, the code stays in but never asks. */
  calendar: boolean;
  /** IDs compiled into this build. */
  ids: string[];
  /** IDs that must not be in it. */
  foreignIds: string[];
  /** Whether the site around the app is part of this build. */
  site: boolean;
}

function attribute(tag: string, name: string): string | undefined {
  return new RegExp(`\\s${name}="([^"]*)"`).exec(tag)?.[1];
}

function decode(text: string): string {
  return text.replaceAll('&quot;', '"').replaceAll('&#39;', "'").replaceAll('&amp;', '&');
}

export function checkPage(dir: string, page: string, o: PolicyOptions): string[] {
  const html = readText(dir, page);
  const problems: string[] = [];
  const inApp = page.startsWith('app/');
  const importMap = /<script type="importmap">([^<]*)<\/script>/.exec(html)?.[1];

  const policy =
    /<meta charset="utf-8"\s*\/?><meta http-equiv="Content-Security-Policy" content="([^"]*)">/.exec(
      html,
    )?.[1];
  const allowed = inApp
    ? [appPolicy(o, sri(importMap ?? ''))]
    : [sitePolicy(), sitePolicy({ offline: true })];
  if (policy === undefined) problems.push('no policy straight after the charset');
  else if (!allowed.includes(policy))
    problems.push('the policy is not the one from scripts/csp.ts');

  for (const [tag, content = ''] of html.matchAll(/<script\b[^>]*>([^<]*)/g)) {
    if (attribute(tag, 'src') === undefined && !(inApp && content === importMap)) {
      problems.push('inline script');
    }
  }
  if (/<style\b/.test(html)) problems.push('inline style element');
  for (const [tag] of html.matchAll(/<[a-z][^>]*>/g)) {
    if (/\sstyle=/.test(tag)) problems.push(`inline style: ${tag}`);
    if (/\son[a-z]+=/.test(tag)) problems.push(`inline event handler: ${tag}`);
    if (/^<script\b[^>]*\ssrc=|^<link\b[^>]*\srel="(stylesheet|modulepreload)"/.test(tag)) {
      problems.push(...checkSubresource(dir, tag));
    }
  }
  for (const [url, integrity] of Object.entries(
    importMap ? (JSON.parse(importMap) as { integrity: Record<string, string> }).integrity : {},
  )) {
    if (!matches(dir, url, integrity)) problems.push(`${url} does not match the import map`);
  }
  return [...problems, ...checkLinks(dir, page, html)].map((problem) => `${page}: ${problem}`);
}

function checkSubresource(dir: string, tag: string): string[] {
  const url = attribute(tag, 'src') ?? attribute(tag, 'href') ?? '';
  if (!/^\/(?!\/)/.test(url)) return [`loads code from elsewhere: ${url}`];
  return matches(dir, url, attribute(tag, 'integrity')) ? [] : [`${url} has no matching integrity`];
}

function matches(dir: string, url: string, integrity: string | undefined): boolean {
  const file = join(dir, url);
  return existsSync(file) && sri(readFileSync(file)) === integrity;
}

function checkLinks(dir: string, page: string, html: string): string[] {
  const base = new URL(page.replace(/index\.html$/, ''), `${ORIGIN}/`);
  return [...html.matchAll(/\s(?:href|src)="([^"]*)"/g)].flatMap(([, value = '']) => {
    const url = new URL(decode(value), base);
    if (url.origin !== ORIGIN) return [];
    const file = fileAt(dir, decodeURIComponent(url.pathname));
    if (!file) return [`broken link: ${value}`];
    // The app's own fragments are routes, not places on a page.
    if (!url.hash || file === APP_PAGE) return [];
    return readText(dir, file).includes(` id="${decodeURIComponent(url.hash.slice(1))}"`)
      ? []
      : [`broken fragment: ${value}`];
  });
}

/** The file GitHub Pages answers with. */
function fileAt(dir: string, pathname: string): string | undefined {
  const path = pathname.slice(1);
  return [path, posix.join(path, 'index.html')].find((candidate) => {
    const file = join(dir, candidate);
    return candidate !== '' && existsSync(file) && statSync(file).isFile();
  });
}

function difference(a: readonly string[], b: readonly string[]): string[] {
  return a.filter((value) => !b.includes(value));
}

function unique(values: Iterable<string>): string[] {
  return [...new Set(values)];
}

export function scopesIn(code: string): string[] {
  return unique(code.match(SHORT_SCOPE) ?? [])
    .filter((name) => !name.endsWith('.com'))
    .map((name) => `https://www.googleapis.com/auth/${name}`);
}

/** Compares the hosts and scopes that the page prints as code with those the app uses. */
export function checkPrivacy(html: string, hosts: string[], scopes: string[]): string[] {
  const code = [...html.matchAll(/<code>([^<]*)<\/code>/g)].map(([, text = '']) => text);
  const namedScopes = unique(code.flatMap((text) => text.match(SCOPE) ?? []));
  const namedHosts = unique(
    code
      .filter((text) => text.startsWith('https://') && !namedScopes.includes(text))
      .map((text) => text.slice('https://'.length).split('/')[0] ?? ''),
  );
  return [
    ...difference(hosts, namedHosts).map((host) => `does not name the host ${host}`),
    ...difference(namedHosts, hosts).map((host) => `names ${host}, which the app cannot reach`),
    ...difference(scopes, namedScopes).map((scope) => `does not name the scope ${scope}`),
    ...difference(namedScopes, scopes).map(
      (scope) => `names ${scope}, which the app never asks for`,
    ),
  ].map((problem) => `privacy/index.html: ${problem}`);
}

/** Every folder of third-party files has a licence in it and is named in the notices. */
function checkLicences(dir: string, files: string[]): string[] {
  const vendor = 'app/vendor/';
  const notices = `${vendor}notices/notices.txt`;
  const assets = files.filter((file) => file.startsWith(vendor) && file !== notices);
  const text = files.includes(notices) ? readText(dir, notices) : '';
  return unique(assets.map((file) => posix.dirname(file))).flatMap((folder) => {
    const inside = assets.filter((file) => posix.dirname(file) === folder);
    const name = folder.slice(vendor.length).split('/')[0] ?? '';
    return [
      ...(inside.some((file) => LICENCE_FILE.test(file)) ? [] : [`${folder} has no licence file`]),
      ...(text.includes(`\n${name}: `) ? [] : [`${folder} is not in ${notices}`]),
    ];
  });
}

export function checkDist(dir: string, o: Expected): string[] {
  const files = walk(dir);
  const pages = files.filter((file) => file.endsWith('.html'));
  const code = files
    .filter((file) => /^app\/(assets\/.*|sw)\.js$/.test(file))
    .map((file) => readText(dir, file))
    .join('\n');
  const required = [APP_PAGE, 'app/sw.js', 'app/manifest.webmanifest'];
  if (o.site) required.push('index.html', '404.html', 'privacy/index.html', '.nojekyll', 'CNAME');

  const problems = difference(required, files).map((file) => `${file} is missing`);
  problems.push(...pages.flatMap((page) => checkPage(dir, page, o)));
  problems.push(...checkLicences(dir, files));
  if (files.includes('privacy/index.html')) {
    problems.push(
      ...checkPrivacy(
        readText(dir, 'privacy/index.html'),
        policyHosts(o),
        scopesIn(code).filter((scope) => o.calendar || !scope.includes('/calendar')),
      ),
    );
  }
  if (!o.gmailHost) {
    for (const text of ['gmail.readonly', 'gmail.googleapis.com']) {
      if (code.includes(text)) problems.push(`the app contains "${text}"`);
    }
  }
  for (const id of o.ids) if (!code.includes(id)) problems.push(`the app does not use "${id}"`);
  for (const id of o.foreignIds) if (code.includes(id)) problems.push(`the app contains "${id}"`);
  return problems;
}

if (import.meta.main) {
  const ids = Object.keys(FULL_BUILD).filter((name) => name.startsWith('VITE_GOOGLE_'));
  const values = () => ids.flatMap((name) => process.env[name] || []);
  applyEnv();
  const own = values();
  const problems = checkDist(join(root, 'dist'), {
    ...policyOptions(),
    calendar: process.env['VITE_CALENDAR'] === 'on',
    ids: own,
    foreignIds: [],
    site: true,
  });
  applyEnv(FULL_BUILD);
  const full = checkDist(join(root, 'dist-full'), {
    ...policyOptions(),
    calendar: process.env['VITE_CALENDAR'] === 'on',
    ids: values(),
    foreignIds: own,
    site: false,
  });
  report(
    'check-dist',
    [
      ...problems.map((problem) => `dist/${problem}`),
      ...full.map((problem) => `dist-full/${problem}`),
    ],
    'both builds are sound',
  );
}
