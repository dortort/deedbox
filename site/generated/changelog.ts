import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { SitePage } from '../content.ts';

/** `source` is the file that a release writes, or null before the first one. */
export function changelogPage(source: string | null): SitePage {
  const entries = (source ?? '')
    .replace(/^# .*\n/, '')
    .trim()
    // Commit subjects are plain text, and one that names a tag must not become one.
    .replaceAll('<', '&lt;');
  return {
    path: '/changelog/',
    frontMatter: {
      title: 'Changelog',
      section: 'project',
      order: 300,
      summary: 'What each version of Deedbox added and fixed.',
    },
    markdown: entries || 'There is no release yet.',
  };
}

export default (): SitePage[] => {
  const file = join(import.meta.dirname, '../../CHANGELOG.md');
  return [changelogPage(existsSync(file) ? readFileSync(file, 'utf8') : null)];
};
