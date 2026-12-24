import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { checkDist, scopesIn } from './check-dist.ts';
import type { Expected } from './check-dist.ts';
import { appPolicy, policyHosts, sitePolicy } from './csp.ts';
import { policyTag } from './html.ts';
import { sri } from './lib.ts';

const SCOPE = 'https://www.googleapis.com/auth/drive.file';
const SCRIPT = `ask("${SCOPE}", "my-client")`;
const expected: Expected = {
  gmailHost: null,
  aiEndpoint: null,
  calendar: false,
  ids: ['my-client'],
  foreignIds: ['their-client'],
  site: true,
};

let dir: string;

function write(file: string, content: string): void {
  mkdirSync(dirname(join(dir, file)), { recursive: true });
  writeFileSync(join(dir, file), content);
}

function sitePage(body: string, policy = sitePolicy()): string {
  return `<html><head><meta charset="utf-8">${policyTag(policy)}<link rel="stylesheet" href="/site.css" integrity="${sri('css')}"></head><body>${body}</body></html>`;
}

const privacy = (extra = '') =>
  sitePage(
    `${policyHosts(expected)
      .map((host) => `<code>https://${host}</code>`)
      .join('')}<code>${SCOPE}</code>${extra}`,
  );

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'deedbox-dist-'));
  const map = JSON.stringify({ integrity: { '/app/assets/a.js': sri(SCRIPT) } });
  write('app/assets/a.js', SCRIPT);
  write('app/sw.js', '');
  write('app/manifest.webmanifest', '{}');
  write(
    'app/index.html',
    `<meta charset="utf-8" />${policyTag(appPolicy(expected, sri(map)))}<script type="importmap">${map}</script><script type="module" src="/app/assets/a.js" integrity="${sri(SCRIPT)}"></script>`,
  );
  write('site.css', 'css');
  write('404.html', sitePage(''));
  write('CNAME', '');
  write('.nojekyll', '');
  write(
    'index.html',
    sitePage(
      '<a href="/app/#/add">App</a><a href="/privacy/#top">P</a><a href="https://example.com/x">X</a>',
    ),
  );
  write('privacy/index.html', privacy('<h2 id="top">Top</h2><a href="../">Home</a>'));
});

afterEach(() => rmSync(dir, { recursive: true }));

it('passes a sound build', () => {
  expect(checkDist(dir, expected)).toEqual([]);
});

it.each<[string, string, string]>([
  ['a page without a policy', '<meta charset="utf-8"><p>', 'no policy'],
  ['a weaker policy', sitePage('', "default-src 'self'"), 'not the one from'],
  ['an inline script', sitePage('<script>alert(1)</script>'), 'inline script'],
  [
    'an import map outside the app',
    sitePage('<script type="importmap">{"integrity":{}}</script>'),
    'inline script',
  ],
  ['a style element', sitePage('<style>a{}</style>'), 'inline style element'],
  ['a style attribute', sitePage('<p style="color:red">'), 'inline style'],
  ['an event handler', sitePage('<p onclick="x()">'), 'event handler'],
  [
    'a third-party script',
    sitePage('<script src="https://cdn.example/x.js"></script>'),
    'elsewhere',
  ],
  [
    'a protocol-relative script',
    sitePage('<script src="//cdn.example/x.js"></script>'),
    'elsewhere',
  ],
  ['a script without integrity', sitePage('<script src="/app/assets/a.js"></script>'), 'integrity'],
  ['a broken link', sitePage('<a href="/docs/">'), 'broken link: /docs/'],
  ['a broken fragment', sitePage('<a href="/privacy/#nowhere">'), 'broken fragment'],
])('refuses %s', (_, page, message) => {
  write('index.html', page);
  const problems = checkDist(dir, expected);
  expect(problems).toHaveLength(1);
  expect(problems[0]).toContain('index.html: ');
  expect(problems[0]).toContain(message);
});

it('refuses a chunk that was changed after the build', () => {
  write('app/assets/a.js', `${SCRIPT};`);
  expect(checkDist(dir, expected)).toEqual([
    'app/index.html: /app/assets/a.js has no matching integrity',
    'app/index.html: /app/assets/a.js does not match the import map',
  ]);
});

it('compares the privacy page with the hosts and scopes in use, in both directions', () => {
  write('privacy/index.html', sitePage(`<code>${SCOPE}</code><h2 id="top">`));
  expect(checkDist(dir, expected)).toContain(
    'privacy/index.html: does not name the host www.googleapis.com',
  );
  write(
    'privacy/index.html',
    privacy(`<h2 id="top"></h2><code>https://api.example.com</code><code>${SCOPE}s</code>`),
  );
  expect(checkDist(dir, expected)).toEqual([
    'privacy/index.html: names api.example.com, which the app cannot reach',
    `privacy/index.html: names ${SCOPE}s, which the app never asks for`,
  ]);
  write('privacy/index.html', privacy('<h2 id="top">').replace(`<code>${SCOPE}</code>`, ''));
  expect(checkDist(dir, expected)).toEqual([
    `privacy/index.html: does not name the scope ${SCOPE}`,
  ]);
});

it('finds scopes however the bundler wrote them', () => {
  expect(
    scopesIn(
      'a=`${b}drive.install`;c="drive.file";d="https://www.googleapis.com/auth/calendar.app.created";e="drive.file drive.appdata"',
    ).map((scope) => scope.split('/').at(-1)),
  ).toEqual(['drive.install', 'drive.file', 'calendar.app.created', 'drive.appdata']);
  expect(scopesIn('drive.files.list();u="https://drive.google.com/x";v="a@gmail.com"')).toEqual([]);
});

it('expects the Calendar permission on the page only when Calendar is offered', () => {
  const calendar = 'https://www.googleapis.com/auth/calendar.app.created';
  write('app/assets/b.js', '"calendar.app.created"');
  expect(checkDist(dir, expected)).toEqual([]);
  expect(checkDist(dir, { ...expected, calendar: true })).toEqual([
    `privacy/index.html: does not name the scope ${calendar}`,
  ]);
});

it('keeps gated code and foreign IDs out, and requires its own IDs', () => {
  write('app/assets/b.js', 'gmail.readonly their-client');
  expect(checkDist(dir, { ...expected, ids: ['other-client'] })).toEqual([
    'the app contains "gmail.readonly"',
    'the app does not use "other-client"',
    'the app contains "their-client"',
  ]);
});

it('wants a licence beside every third-party file, and its folder in the notices', () => {
  write('app/vendor/notices/notices.txt', 'Files\n\nfonts: a font');
  write('app/vendor/fonts/a.ttf', '');
  write('app/vendor/fonts/OFL.txt', '');
  expect(checkDist(dir, expected)).toEqual([]);
  write('app/vendor/fonts/more/b.ttf', '');
  write('app/vendor/model/LICENSE.txt', '');
  expect(checkDist(dir, expected)).toEqual([
    'app/vendor/fonts/more has no licence file',
    'app/vendor/model is not in app/vendor/notices/notices.txt',
  ]);
});

it('notices a missing file', () => {
  rmSync(join(dir, 'app/sw.js'));
  expect(checkDist(dir, expected)).toEqual(['app/sw.js is missing']);
});
