import { join } from 'node:path';
import { readFragments } from '../content.ts';
import type { Fragment, SitePage } from '../content.ts';

export function privacyPage(fragments: (Fragment & { markdown: string })[]): SitePage {
  const topics = fragments.map(({ title, markdown }) => `## ${title}\n\n${markdown.trim()}`);
  const changes = fragments
    .flatMap((fragment) => fragment.changes ?? [])
    .toSorted((a, b) => b.date.localeCompare(a.date))
    .map(({ date, text }) => `- ${date}: ${text}`);
  return {
    path: '/privacy/',
    frontMatter: {
      title: 'Privacy',
      section: 'project',
      order: 100,
      summary: 'What data Deedbox handles, where it goes, and why.',
    },
    markdown: [...topics, '## Changes to this page', changes.join('\n')].join('\n\n'),
  };
}

export default (): SitePage[] => [privacyPage(readFragments(join(import.meta.dirname, '..')))];
