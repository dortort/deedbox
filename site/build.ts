import { existsSync, globSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { Marked, Renderer } from 'marked';
import type { Tokens } from 'marked';
import { build } from 'vite';
import { sitePolicy } from '../scripts/csp.ts';
import { addIntegrity, insertAfterCharset, policyTag } from '../scripts/html.ts';
import { isIncluded, readContent } from './content.ts';
import type { SitePage } from './content.ts';
import { ORIGIN, contents, escapeHtml, layout } from './layout.ts';
import type { InteractivePage } from './layout.ts';
import { buildIndex } from './searchIndex.ts';

const NOT_FOUND = '/404/';
const CONTENTS = '{{contents}}';

type ViteManifest = Record<string, { file: string; css?: string[] }>;

/** Heading IDs follow GitHub's rule, so a link works in both places. */
export function slug(text: string): string {
  return text
    .trim()
    .toLowerCase()
    .replaceAll(/[^\p{L}\p{N}\s_-]/gu, '')
    .replaceAll(/\s/g, '-');
}

export interface Size {
  width: number;
  height: number;
}

export type SizeOf = (src: string) => Size;

const SCREENSHOT = /^\/media\/[a-z0-9/-]+-light\.webp$/;
const VIDEO = /^video (\/media\/[a-z0-9/-]+)\.mp4$/;
// Screenshots are taken at twice the CSS pixels of the window.
const SCALE = 2;

/** Reads the size of a WebP picture from the header of its lossy, lossless or extended form. */
export function webpSize(file: Buffer): Size {
  if (file.toString('latin1', 0, 4) !== 'RIFF' || file.toString('latin1', 8, 12) !== 'WEBP') {
    throw new Error('not a WebP picture');
  }
  switch (file.toString('latin1', 12, 16)) {
    case 'VP8 ':
      return { width: file.readUInt16LE(26) & 0x3fff, height: file.readUInt16LE(28) & 0x3fff };
    case 'VP8L': {
      const bits = file.readUInt32LE(21);
      return { width: (bits & 0x3fff) + 1, height: ((bits >> 14) & 0x3fff) + 1 };
    }
    case 'VP8X':
      return { width: file.readUIntLE(24, 3) + 1, height: file.readUIntLE(27, 3) + 1 };
    default:
      throw new Error('a WebP picture of an unknown form');
  }
}

/** The pictures, videos, posters and captions of the guides, as paths below `content/`. */
export function mediaFiles(root: string): string[] {
  return globSync('media/**/*', { cwd: join(root, 'content'), withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => relative(join(root, 'content'), join(entry.parentPath, entry.name)))
    .toSorted();
}

const noMedia: SizeOf = (src) => {
  throw new Error(`${src} has no size`);
};

export function render(
  markdown: string,
  sizeOf: SizeOf = noMedia,
): { html: string; headings: string[]; text: string } {
  const headings: string[] = [];
  const used = new Map<string, number>();
  let media = 0;
  const loading = () => (media++ === 0 ? '' : ' loading="lazy"');
  const marked = new Marked({
    renderer: {
      image(token: Tokens.Image): string {
        if (!SCREENSHOT.test(token.href)) return Renderer.prototype.image.call(this, token);
        if (!token.text.trim()) throw new Error(`${token.href} has no alt text`);
        const { width, height } = sizeOf(token.href);
        const dark = token.href.replace(/-light\.webp$/, '-dark.webp');
        return `<picture><source srcset="${dark}" media="(prefers-color-scheme: dark)"><img src="${token.href}" alt="${escapeHtml(token.text)}" width="${width / SCALE}" height="${height / SCALE}"${loading()}></picture>`;
      },
      code(token: Tokens.Code): string {
        const base = VIDEO.exec(token.lang ?? '')?.[1];
        if (!base) return Renderer.prototype.code.call(this, token);
        const { width, height } = sizeOf(`${base}.webp`);
        loading();
        return `<figure class="video"><video controls preload="none" playsinline poster="${base}.webp" width="${width}" height="${height}"><source src="${base}.mp4" type="video/mp4"><track kind="captions" src="${base}.vtt" srclang="en" label="English" default></video><figcaption>${escapeHtml(token.text.trim())}</figcaption></figure>\n`;
      },
      heading({ tokens, depth }: Tokens.Heading): string {
        const html = this.parser.parseInline(tokens);
        const text = plain(html, '');
        headings.push(text);
        const base = slug(text);
        const count = used.get(base) ?? 0;
        used.set(base, count + 1);
        return `<h${depth} id="${count ? `${base}-${count}` : base}">${html}</h${depth}>\n`;
      },
      // A browser that cannot hyphenate, or has a wide font, may not fit a table on a phone.
      table(token: Tokens.Table): string {
        const label = escapeHtml(headings.at(-1) ?? 'Table');
        const table = Renderer.prototype.table.call(this, token);
        return `<div class="table" role="group" aria-label="${label}" tabindex="0">${table}</div>\n`;
      },
    },
  });
  const html = marked.parse(markdown, { async: false });
  return { html, headings, text: plain(html) };
}

function plain(html: string, tag = ' '): string {
  return html
    .replaceAll(/<[^>]+>/g, tag)
    .replaceAll('&lt;', '<')
    .replaceAll('&gt;', '>')
    .replaceAll('&quot;', '"')
    .replaceAll('&#39;', "'")
    .replaceAll('&amp;', '&')
    .replaceAll(/\s+/g, ' ')
    .trim();
}

export async function readPages(root: string): Promise<SitePage[]> {
  const modules = globSync('generated/*.ts', { cwd: root }).filter(
    (file) => !file.endsWith('.test.ts'),
  );
  const generated = await Promise.all(
    modules.toSorted().map(async (file) => {
      const module = (await import(join(root, file))) as { default: () => SitePage[] };
      return module.default();
    }),
  );
  const pages = [...readContent(root), ...generated.flat()].filter((page) =>
    isIncluded(page.frontMatter),
  );
  const paths = pages.map(({ path }) => path);
  const twice = paths.find((path, index) => paths.indexOf(path) !== index);
  if (twice) throw new Error(`two pages at ${twice}`);
  return pages;
}

async function bundle(root: string, outDir: string, inputs: string[]): Promise<ViteManifest> {
  await build({
    configFile: false,
    root,
    logLevel: 'warn',
    build: {
      outDir,
      emptyOutDir: false,
      assetsInlineLimit: 0,
      manifest: true,
      target: 'baseline-widely-available',
      modulePreload: { polyfill: false },
      rolldownOptions: { input: inputs.map((input) => join(root, input)) },
    },
  });
  const manifest = join(outDir, '.vite/manifest.json');
  const entries = JSON.parse(readFileSync(manifest, 'utf8')) as ViteManifest;
  rmSync(dirname(manifest), { recursive: true });
  return entries;
}

/** The store and a test on a phone sign the package with different keys, so there may be several. */
export function assetLinks(fingerprints: string): string {
  const all = fingerprints.split(',').map((one) => one.trim().toUpperCase());
  const wrong = all.find((one) => !/^[\dA-F]{2}(:[\dA-F]{2}){31}$/.test(one));
  if (wrong !== undefined) {
    throw new Error(`VITE_PLAY_FINGERPRINT has no SHA-256 fingerprint at “${wrong}”`);
  }
  return JSON.stringify([
    {
      relation: ['delegate_permission/common.handle_all_urls'],
      target: {
        namespace: 'android_app',
        package_name: 'dev.dortort.deedbox',
        sha256_cert_fingerprints: all,
      },
    },
  ]);
}

export async function buildSite(outDir: string, root = import.meta.dirname): Promise<void> {
  const write = (path: string, content: string | Buffer) => {
    mkdirSync(dirname(join(outDir, path)), { recursive: true });
    writeFileSync(join(outDir, path), content);
  };
  const interactive = globSync('interactive/*/page.ts', { cwd: root })
    .toSorted()
    .map((file) => dirname(file));
  const manifest = await bundle(root, outDir, [
    'styles/site.css',
    'scripts/search.ts',
    ...interactive.map((folder) => `${folder}/main.ts`),
  ]);
  const asset = (source: string) => {
    const entry = manifest[source];
    if (!entry) throw new Error(`${source} was not built`);
    return {
      file: `/${entry.file}`,
      css: (entry.css ?? []).map((file) => `/${file}`),
    };
  };
  const finish = (html: string, policy: string) =>
    insertAfterCharset(
      addIntegrity(html, (url) => readFileSync(join(outDir, url))),
      policyTag(policy),
    );
  const styles = [asset('styles/site.css').file];
  const sizeOf = (src: string) => webpSize(readFileSync(join(root, 'content', src)));
  const pages = await readPages(root);

  const documents = pages.map((page) => {
    const { path, frontMatter } = page;
    const markdown = page.markdown.replace(CONTENTS, () => contents(pages, path));
    const { html, headings, text } = render(markdown, sizeOf);
    const body = path === '/' ? html : `<h1>${escapeHtml(frontMatter.title)}</h1>\n${html}`;
    write(
      path === NOT_FOUND ? '404.html' : `${path}index.html`,
      finish(
        layout({
          title: frontMatter.title,
          description: frontMatter.summary,
          path,
          body,
          pages,
          styles,
          scripts: frontMatter.section ? [asset('scripts/search.ts').file] : [],
        }),
        sitePolicy(),
      ),
    );
    return {
      id: path,
      title: frontMatter.title,
      summary: frontMatter.summary ?? '',
      headings: headings.join(' '),
      text,
    };
  });

  const interactivePaths = await Promise.all(
    interactive.map(async (folder) => {
      const module = (await import(join(root, folder, 'page.ts'))) as { default: InteractivePage };
      const { title, body, policy } = module.default;
      const path = `/${folder.slice('interactive/'.length)}/`;
      const script = asset(`${folder}/main.ts`);
      write(
        `${path}index.html`,
        finish(
          layout({
            title,
            path,
            body,
            pages,
            styles: [...styles, ...script.css],
            scripts: [script.file],
          }),
          sitePolicy({ offline: policy === 'offline' }),
        ),
      );
      return path;
    }),
  );

  const listed = pages.map(({ path }) => path).filter((path) => path !== NOT_FOUND);
  write('search.json', buildIndex(documents.filter(({ id }) => id !== '/' && id !== NOT_FOUND)));
  write(
    'sitemap.xml',
    `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${[
      ...listed,
      ...interactivePaths,
    ]
      .map((path) => `<url><loc>${ORIGIN}${path}</loc></url>`)
      .join('\n')}\n</urlset>\n`,
  );
  for (const file of mediaFiles(root)) {
    write(file, readFileSync(join(root, 'content', file)));
  }
  const fingerprints = process.env['VITE_PLAY_FINGERPRINT'];
  if (fingerprints) write('.well-known/assetlinks.json', assetLinks(fingerprints));
  if (!existsSync(join(outDir, '404.html'))) throw new Error('content/404.md is missing');
}
