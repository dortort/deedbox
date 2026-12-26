import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import MiniSearch from 'minisearch';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { sitePolicy } from '../scripts/csp.ts';
import { assetLinks, buildSite, render, webpSize } from './build.ts';
import { SEARCH_OPTIONS } from './searchIndex.ts';

const FINGERPRINT = Array.from({ length: 32 }, () => 'AB').join(':');

let root: string;
let out: string;

const files: Record<string, string> = {
  'styles/site.css': 'body { color: black }',
  'scripts/search.ts': 'console.log("search");',
  'public/.nojekyll': '',
  'content/index.md': '---\ntitle: Home\n---\n# Welcome\n',
  'content/404.md': '---\ntitle: Not found\n---\nGone.\n',
  'content/docs/links.md':
    '---\ntitle: Share links\nsection: guides\nsummary: Send one file.\n---\n## Before you start\n\nPassphrase & <b>more</b>\n',
  'content/docs/calendar.md': '---\ntitle: Calendar\nsection: guides\nwhen: calendar\n---\n',
  'generated/types.ts':
    "export default () => [{ path: '/docs/types/', frontMatter: { title: 'Types', section: 'reference' }, markdown: 'All of them.' }];",
  'interactive/unlock/page.ts':
    "export default { title: 'Unlock', body: '<h1>Unlock</h1>', policy: 'offline' };",
  'interactive/unlock/main.ts': "import './unlock.css'; console.log('unlock');",
  'interactive/unlock/unlock.css': 'h1 { color: red }',
};

const read = (path: string) => readFileSync(join(out, path), 'utf8');

function webp(form: 'VP8 ' | 'VP8L' | 'VP8X', width: number, height: number): Buffer {
  const file = Buffer.alloc(30);
  file.write('RIFF', 0, 'latin1');
  file.write('WEBP', 8, 'latin1');
  file.write(form, 12, 'latin1');
  if (form === 'VP8 ') {
    file.writeUInt16LE(width, 26);
    file.writeUInt16LE(height, 28);
  } else if (form === 'VP8L') {
    file.writeUInt32LE((width - 1) | ((height - 1) << 14), 21);
  } else {
    file.writeUIntLE(width - 1, 24, 3);
    file.writeUIntLE(height - 1, 27, 3);
  }
  return file;
}

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'deedbox-site-'));
  out = join(root, 'out');
  for (const [file, content] of Object.entries(files)) {
    mkdirSync(dirname(join(root, file)), { recursive: true });
    writeFileSync(join(root, file), content);
  }
  vi.stubEnv('VITE_CALENDAR', 'off');
  vi.stubEnv('VITE_PLAY_FINGERPRINT', '');
});

afterEach(() => {
  vi.unstubAllEnvs();
  rmSync(root, { recursive: true });
});

it('lists every page of the documentation with what it covers', async () => {
  const index = '---\ntitle: Docs\nsection: start\n---\n{{contents}}\n';
  writeFileSync(join(root, 'content/docs/index.md'), index);
  await buildSite(out, root);
  const page = read('docs/index.html');
  expect(page).toContain('<li><a href="/docs/links/">Share links</a>: Send one file.</li>');
  expect(page).toContain('<li><a href="/docs/types/">Types</a></li>');
  expect(page).not.toContain('{{');
  expect(page).not.toContain('/docs/calendar/');
});

it('builds content, generated and interactive pages', async () => {
  await buildSite(out, root);

  const guide = read('docs/links/index.html');
  expect(guide).toContain('<h1>Share links</h1>');
  expect(guide).toContain('<h2 id="before-you-start">');
  expect(guide).toContain('<a href="/docs/types/">Types</a>');
  expect(guide).toContain(`content="${sitePolicy()}"`);
  expect(guide).toMatch(/<script type="module" src="\/assets\/[^"]+" integrity="sha256-/);
  expect(read('404.html')).toContain('Gone.');
  expect(existsSync(join(out, '.nojekyll'))).toBe(true);
  expect(existsSync(join(out, '.vite'))).toBe(false);

  const unlock = read('unlock/index.html');
  expect(unlock).toContain(`content="${sitePolicy({ offline: true })}"`);
  expect(unlock.match(/rel="stylesheet"/g)).toHaveLength(2);

  const sitemap = read('sitemap.xml');
  expect(sitemap).toContain('/unlock/</loc>');
  expect(sitemap).not.toContain('404');

  const index = MiniSearch.loadJSON(read('search.json'), SEARCH_OPTIONS);
  expect(index.search('passphras')[0]).toMatchObject({
    id: '/docs/links/',
    title: 'Share links',
    summary: 'Send one file.',
  });
});

it('leaves out the pages of a switch that is off', async () => {
  await buildSite(out, root);
  expect(existsSync(join(out, 'docs/calendar'))).toBe(false);
  expect(read('docs/links/index.html')).not.toContain('Calendar');
  vi.stubEnv('VITE_CALENDAR', 'on');
  await buildSite(out, root);
  expect(read('docs/links/index.html')).toContain('/docs/calendar/');
});

it('publishes the Android link file only with a fingerprint', async () => {
  await buildSite(out, root);
  expect(existsSync(join(out, '.well-known'))).toBe(false);
  vi.stubEnv('VITE_PLAY_FINGERPRINT', FINGERPRINT);
  await buildSite(out, root);
  expect(JSON.parse(read('.well-known/assetlinks.json'))).toMatchObject([
    {
      relation: ['delegate_permission/common.handle_all_urls'],
      target: {
        namespace: 'android_app',
        package_name: 'dev.dortort.deedbox',
        sha256_cert_fingerprints: [FINGERPRINT],
      },
    },
  ]);
});

it('takes the fingerprints of several keys, and nothing that is none', () => {
  const other = FINGERPRINT.replace('AB', 'CD');
  expect(JSON.parse(assetLinks(`${FINGERPRINT}, ${other.toLowerCase()}`))).toMatchObject([
    { target: { sha256_cert_fingerprints: [FINGERPRINT, other] } },
  ]);
  for (const wrong of ['AB:CD', `${FINGERPRINT},`, `${FINGERPRINT}:AB`, 'G'.repeat(95)]) {
    expect(() => assetLinks(wrong)).toThrow('VITE_PLAY_FINGERPRINT');
  }
});

it('refuses two pages at one place of the navigation', async () => {
  const page = (title: string) => `---\ntitle: ${title}\nsection: guides\norder: 200\n---\n`;
  writeFileSync(join(root, 'content/docs/a.md'), page('A'));
  writeFileSync(join(root, 'content/docs/b.md'), page('B'));
  await expect(buildSite(out, root)).rejects.toThrow('/docs/a/ and /docs/b/');
});

it('refuses two pages at one address', async () => {
  writeFileSync(join(root, 'content/docs/types.md'), '---\ntitle: Types\n---\n');
  await expect(buildSite(out, root)).rejects.toThrow('two pages at /docs/types/');
});

it('gives headings the IDs that GitHub gives them', () => {
  const { html, headings } = render('## Use `x` & y\n\n## Again\n\n## Again');
  expect(headings).toEqual(['Use x & y', 'Again', 'Again']);
  expect(html.match(/id="[^"]*"/g)).toEqual(['id="use-x--y"', 'id="again"', 'id="again-1"']);
});

it('puts a table in a box that scrolls and has the name of its section', () => {
  const { html, text } = render('## Yours & mine\n\n| A | B |\n|---|---|\n| 1 | 2 |');
  expect(html).toContain(
    '<div class="table" role="group" aria-label="Yours &amp; mine" tabindex="0"><table>',
  );
  expect(text).toBe('Yours & mine A B 1 2');
});

it('reads the size of every form of WebP picture', () => {
  expect(webpSize(webp('VP8 ', 2560, 1600))).toEqual({ width: 2560, height: 1600 });
  expect(webpSize(webp('VP8L', 900, 412))).toEqual({ width: 900, height: 412 });
  expect(webpSize(webp('VP8X', 1280, 800))).toEqual({ width: 1280, height: 800 });
  expect(() => webpSize(Buffer.from('\x89PNG\r\n\x1a\n'.padEnd(30)))).toThrow('not a WebP');
});

it('shows a screenshot in the theme of the reader, at its size in CSS pixels', () => {
  const sizeOf = () => ({ width: 2560, height: 1600 });
  const { html } = render(
    '![Home & more](/media/a/home-light.webp)\n\n![Later](/media/a/later-light.webp)',
    sizeOf,
  );
  expect(html).toBe(
    '<p><picture><source srcset="/media/a/home-dark.webp" media="(prefers-color-scheme: dark)"><img src="/media/a/home-light.webp" alt="Home &amp; more" width="1280" height="800"></picture></p>\n' +
      '<p><picture><source srcset="/media/a/later-dark.webp" media="(prefers-color-scheme: dark)"><img src="/media/a/later-light.webp" alt="Later" width="1280" height="800" loading="lazy"></picture></p>\n',
  );
  expect(() => render('![ ](/media/a/home-light.webp)', sizeOf)).toThrow('has no alt text');
  expect(() => render('![Home](/media/a/home-light.webp)')).toThrow('has no size');
});

it('shows a video with its poster and captions, and loads later pictures lazily', () => {
  const sizes: string[] = [];
  const sizeOf = (src: string) => {
    sizes.push(src);
    return { width: 1280, height: 800 };
  };
  const { html, text } = render(
    'Intro.\n\n```video /media/records/keep-a-record.mp4\nKeep a record <from> start to end.\n```\n\n![Insurance](/media/records/insurance-light.webp)\n\n```ts\nconst a = 1;\n```',
    sizeOf,
  );
  expect(html).toContain(
    '<figure class="video"><video controls preload="none" playsinline poster="/media/records/keep-a-record.webp" width="1280" height="800"><source src="/media/records/keep-a-record.mp4" type="video/mp4"><track kind="captions" src="/media/records/keep-a-record.vtt" srclang="en" label="English" default></video><figcaption>Keep a record &lt;from&gt; start to end.</figcaption></figure>',
  );
  expect(html).toContain('width="640" height="400" loading="lazy">');
  expect(html).toContain('<pre><code class="language-ts">const a = 1;');
  expect(sizes).toEqual([
    '/media/records/keep-a-record.webp',
    '/media/records/insurance-light.webp',
  ]);
  expect(text).toContain('Keep a record <from> start to end.');
});

it('copies the media of the guides, and marks a guide with a video in the contents', async () => {
  const media = {
    'content/media/links/send-light.webp': webp('VP8 ', 1600, 900),
    'content/media/links/send-dark.webp': webp('VP8 ', 1600, 900),
    'content/media/links/send-a-link.webp': webp('VP8X', 1280, 800),
    'content/media/links/send-a-link.mp4': Buffer.from('mp4'),
    'content/media/links/send-a-link.vtt': Buffer.from('WEBVTT\n'),
  };
  for (const [file, content] of Object.entries(media)) {
    mkdirSync(dirname(join(root, file)), { recursive: true });
    writeFileSync(join(root, file), content);
  }
  writeFileSync(
    join(root, 'content/docs/links.md'),
    '---\ntitle: Share links\nsection: guides\nsummary: Send one file.\n---\n```video /media/links/send-a-link.mp4\nSend a link.\n```\n\n![Sending](/media/links/send-light.webp)\n',
  );
  writeFileSync(join(root, 'content/docs/index.md'), '---\ntitle: Docs\n---\n{{contents}}\n');
  await buildSite(out, root);
  for (const file of Object.keys(media)) {
    expect(existsSync(join(out, file.slice('content/'.length)))).toBe(true);
  }
  expect(read('docs/links/index.html')).toContain('width="800" height="450"');
  expect(read('docs/index.html')).toContain(
    '<li><a href="/docs/links/">Share links</a> (video): Send one file.</li>',
  );
});
