import { globSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

export type Section = 'start' | 'guides' | 'reference' | 'project';

export interface FrontMatter {
  title: string;
  /** Pages without a section stay out of the navigation. */
  section?: Section;
  order?: number;
  summary?: string;
  /** Left out of a build with another setting. */
  when?: 'calendar' | 'gmail' | 'drive' | 'drive.file';
}

export interface SitePage {
  /** The URL, for example `/docs/share-links/`. */
  path: string;
  frontMatter: FrontMatter;
  markdown: string;
}

export interface Fragment extends FrontMatter {
  changes?: { date: string; text: string }[];
}

const FENCE = /^---\n([\s\S]*?)\n---\n?/;

/**
 * Front matter is `key: value`. A value that starts with `[` or `{` is JSON and may go on over
 * indented lines, so the same block is also valid YAML.
 */
export function parsePage<T extends FrontMatter>(
  source: string,
  name: string,
): { frontMatter: T; markdown: string } {
  const block = FENCE.exec(source);
  if (!block) throw new Error(`${name}: no front matter`);
  const entries = (block[1] ?? '')
    .replaceAll(/\n\s+/g, ' ')
    .split('\n')
    .map((line) => {
      const colon = line.indexOf(':');
      if (colon < 1) throw new Error(`${name}: cannot read "${line}"`);
      return [line.slice(0, colon).trim(), parseValue(line.slice(colon + 1).trim())] as const;
    });
  const frontMatter = Object.fromEntries(entries) as Partial<T>;
  if (typeof frontMatter.title !== 'string') throw new Error(`${name}: no title`);
  return { frontMatter: frontMatter as T, markdown: source.slice(block[0].length) };
}

function parseValue(value: string): unknown {
  if (/^[[{"]/.test(value)) return JSON.parse(value);
  return /^\d+$/.test(value) ? Number(value) : value;
}

export function isIncluded({ when }: Pick<FrontMatter, 'when'>): boolean {
  switch (when) {
    case undefined:
      return true;
    case 'calendar':
      return process.env['VITE_CALENDAR'] === 'on';
    case 'gmail':
      return process.env['VITE_GMAIL_IMPORT'] === 'on';
    case 'drive':
      return process.env['VITE_DRIVE_SCOPE'] === 'drive';
    case 'drive.file':
      return process.env['VITE_DRIVE_SCOPE'] !== 'drive';
    default:
      throw new Error(`unknown "when: ${String(when)}"`);
  }
}

function urlOf(file: string): string {
  const path = file.replace(/\.md$/, '').replace(/(^|\/)index$/, '');
  return path ? `/${path}/` : '/';
}

/** Two pages in one place of the navigation would change places with their titles. */
function assertOrder(pages: readonly SitePage[]): void {
  const taken = new Map<string, string>();
  for (const { frontMatter, path } of pages) {
    const { order, section } = frontMatter;
    if (section === undefined || order === undefined) continue;
    const place = `${section} ${order}`;
    const other = taken.get(place);
    if (other !== undefined) throw new Error(`${other} and ${path} both have the order ${place}`);
    taken.set(place, path);
  }
}

export function readContent(root: string): SitePage[] {
  const pages = globSync('**/*.md', { cwd: join(root, 'content') })
    .toSorted()
    .map((file) => ({
      path: urlOf(file),
      ...parsePage<FrontMatter>(readFileSync(join(root, 'content', file), 'utf8'), file),
    }));
  assertOrder(pages);
  return pages.filter(({ frontMatter }) => isIncluded(frontMatter));
}

export function readFragments(root: string): (Fragment & { markdown: string })[] {
  return globSync('privacy/*.md', { cwd: root })
    .toSorted()
    .map((file) => {
      const { frontMatter, markdown } = parsePage<Fragment>(
        readFileSync(join(root, file), 'utf8'),
        file,
      );
      return { ...frontMatter, markdown };
    })
    .filter(isIncluded)
    .toSorted((a, b) => (a.order ?? 0) - (b.order ?? 0));
}
