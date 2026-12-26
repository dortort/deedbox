import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Section, SitePage } from './content.ts';

export interface InteractivePage {
  title: string;
  body: string;
  /** An offline page may not connect to anything, this origin included. */
  policy?: 'offline';
}

export interface LayoutOptions {
  title: string;
  description?: string | undefined;
  path: string;
  body: string;
  pages: readonly SitePage[];
  styles: readonly string[];
  scripts: readonly string[];
}

export const ORIGIN = 'https://deedbox.dortort.dev';

const SOURCE = 'https://github.com/dortort/deedbox';

/** The lockup from the brand folder, inline so that its ink takes the colour of the text. */
function inlineLogo(svg: string): string {
  const viewBox = /viewBox="([^"]+)"/.exec(svg)?.[1];
  if (!viewBox) throw new Error('the logo has no viewBox');
  const inside = svg
    .slice(svg.indexOf('>') + 1, svg.lastIndexOf('</svg>'))
    .replace(/<title>[^<]*<\/title>/, '')
    .replaceAll(/>\s+</g, '><')
    .trim();
  return `<svg class="logo" viewBox="${viewBox}" role="img" aria-label="Deedbox">${inside}</svg>`;
}

const LOGO = inlineLogo(readFileSync(join(import.meta.dirname, '../brand/logo.svg'), 'utf8'));

const SECTIONS: Record<Section, string> = {
  start: 'Start here',
  guides: 'Guides',
  reference: 'Reference',
  project: 'Project',
};

export function escapeHtml(text: string): string {
  return text
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
}

function link(href: string, text: string, current: string): string {
  const here = href === current ? ' aria-current="page"' : '';
  return `<a href="${href}"${here}>${escapeHtml(text)}</a>`;
}

function pagesOf(pages: readonly SitePage[], section: string): SitePage[] {
  return pages
    .filter(({ frontMatter }) => frontMatter.section === section)
    .toSorted(
      (a, b) =>
        (a.frontMatter.order ?? 0) - (b.frontMatter.order ?? 0) || a.path.localeCompare(b.path),
    );
}

/** The section lists, in the order of each page's front matter. */
export function navigation(pages: readonly SitePage[], current: string): string {
  return Object.entries(SECTIONS)
    .map(([section, heading]) => {
      const items = pagesOf(pages, section).map(
        ({ path, frontMatter }) => `<li>${link(path, frontMatter.title, current)}</li>`,
      );
      return items.length ? `<h2>${heading}</h2><ul>${items.join('')}</ul>` : '';
    })
    .join('');
}

/** What each page of the documentation covers, as Markdown. */
export function contents(pages: readonly SitePage[], current: string): string {
  return ['start', 'guides', 'reference']
    .flatMap((section) => pagesOf(pages, section))
    .filter(({ path }) => path !== current)
    .map(({ path, markdown, frontMatter: { title, summary } }) => {
      const entry = `[${title}](${path})${/^```video /m.test(markdown) ? ' (video)' : ''}`;
      return summary ? `- ${entry}: ${summary}` : `- ${entry}`;
    })
    .join('\n');
}

const SEARCH = `<form class="search" role="search" data-search>
<label for="search">Search the docs</label>
<input id="search" type="search" autocomplete="off">
<ul data-results></ul>
<p data-status role="status"></p>
</form>`;

export function layout(o: LayoutOptions): string {
  const inDocs = o.pages.some(({ path, frontMatter }) => path === o.path && frontMatter.section);
  const has = (path: string) => o.pages.some((page) => page.path === path);
  const title = o.path === '/' ? o.title : `${o.title} · Deedbox`;
  const footer = [
    ...(has('/docs/') ? [link('/docs/', 'Docs', o.path)] : []),
    ...(has('/privacy/') ? [link('/privacy/', 'Privacy', o.path)] : []),
    ...(has('/security/') ? [link('/security/', 'Security', o.path)] : []),
    ...(has('/changelog/') ? [link('/changelog/', 'Changelog', o.path)] : []),
    link(SOURCE, 'Source code', o.path),
  ];
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="light dark">
<title>${escapeHtml(title)}</title>
${o.description ? `<meta name="description" content="${escapeHtml(o.description)}">\n` : ''}<link rel="canonical" href="${ORIGIN}${o.path}">
<link rel="icon" href="/favicon.ico" sizes="32x32">
<link rel="icon" href="/app/icon.svg" type="image/svg+xml">
<link rel="apple-touch-icon" href="/app/icon-180.png">
<meta property="og:type" content="website">
<meta property="og:title" content="${escapeHtml(title)}">
${o.description ? `<meta property="og:description" content="${escapeHtml(o.description)}">\n` : ''}<meta property="og:url" content="${ORIGIN}${o.path}">
<meta property="og:image" content="${ORIGIN}/avatar.png">
<meta name="twitter:card" content="summary">
${o.styles.map((href) => `<link rel="stylesheet" href="${href}">`).join('\n')}
${o.scripts.map((src) => `<script type="module" src="${src}"></script>`).join('\n')}
</head>
<body>
<a class="skip" href="#main">Skip to content</a>
<header><a class="brand" href="/"${o.path === '/' ? ' aria-current="page"' : ''}>${LOGO}</a><a class="button" href="/app/">Open Deedbox</a></header>
<div class="${inDocs ? 'docs' : o.path === '/' ? 'home' : 'page'}">
<main id="main" tabindex="-1">
${inDocs ? '<a class="contents" href="#contents">Contents and search</a>' : ''}
${o.body}
</main>
${inDocs ? `<nav id="contents" tabindex="-1" aria-label="Documentation">${SEARCH}${navigation(o.pages, o.path)}</nav>` : ''}
</div>
<footer>${footer.join('')}</footer>
</body>
</html>
`;
}
