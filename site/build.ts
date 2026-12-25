import { existsSync, globSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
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
/** Stands in a page for the list of the others. */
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

export function render(markdown: string): { html: string; headings: string[]; text: string } {
  const headings: string[] = [];
  const used = new Map<string, number>();
  const marked = new Marked({
    renderer: {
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

/**
 * Lets the Android package open this site without a browser bar. A package is signed with one key
 * for the store and with another for a test on a phone, so there may be several, with commas.
 */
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
  const write = (path: string, content: string) => {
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
  const pages = await readPages(root);

  const documents = pages.map((page) => {
    const { path, frontMatter } = page;
    const markdown = page.markdown.replace(CONTENTS, () => contents(pages, path));
    const { html, headings, text } = render(markdown);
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
  const images = globSync('content/images/*', { cwd: root });
  for (const image of images) {
    const name = image.slice('content'.length);
    mkdirSync(dirname(join(outDir, name)), { recursive: true });
    writeFileSync(join(outDir, name), readFileSync(join(root, image)));
  }
  const fingerprints = process.env['VITE_PLAY_FINGERPRINT'];
  if (fingerprints) write('.well-known/assetlinks.json', assetLinks(fingerprints));
  if (!existsSync(join(outDir, '404.html'))) throw new Error('content/404.md is missing');
}
