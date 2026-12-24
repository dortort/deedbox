import { afterEach, expect, it, vi } from 'vitest';
import { isIncluded, parsePage } from './content.ts';
import { privacyPage } from './generated/privacy.ts';
import { navigation } from './layout.ts';
import type { FrontMatter, SitePage } from './content.ts';

afterEach(() => vi.unstubAllEnvs());

it('reads front matter', () => {
  expect(
    parsePage(
      '---\ntitle: "Links: a guide"\norder: 20\nsummary: Files: shared\nchanges:\n  [{ "date": "2026-12-24",\n     "text": "New" }]\n---\nBody\n---\nmore',
      'x.md',
    ),
  ).toEqual({
    frontMatter: {
      title: 'Links: a guide',
      order: 20,
      summary: 'Files: shared',
      changes: [{ date: '2026-12-24', text: 'New' }],
    },
    markdown: 'Body\n---\nmore',
  });
});

it.each([
  ['# No front matter', 'no front matter'],
  ['---\norder: 1\n---\n', 'no title'],
  ['---\ntitle: A\nnonsense\n---\n', 'nonsense'],
])('refuses %j', (source, message) => {
  expect(() => parsePage(source, 'x.md')).toThrow(message);
});

it('follows the build switches', () => {
  vi.stubEnv('VITE_CALENDAR', 'on');
  vi.stubEnv('VITE_GMAIL_IMPORT', 'off');
  expect(isIncluded({})).toBe(true);
  expect(isIncluded({ when: 'calendar' })).toBe(true);
  expect(isIncluded({ when: 'gmail' })).toBe(false);
  expect(() => isIncluded({ when: 'calender' as 'calendar' })).toThrow('calender');
});

function page(path: string, frontMatter: Partial<FrontMatter>): SitePage {
  return { path, frontMatter: { title: path, ...frontMatter }, markdown: '' };
}

it('derives the navigation from sections and order', () => {
  const html = navigation(
    [
      page('/privacy/', { section: 'project' }),
      page('/docs/b/', { section: 'guides', order: 200, title: 'B & more' }),
      page('/docs/a/', { section: 'guides', order: 100, title: 'A' }),
      page('/', {}),
    ],
    '/docs/a/',
  );
  expect(html).toBe(
    '<h2>Guides</h2><ul><li><a href="/docs/a/" aria-current="page">A</a></li><li><a href="/docs/b/">B &amp; more</a></li></ul><h2>Project</h2><ul><li><a href="/privacy/">/privacy/</a></li></ul>',
  );
});

it('assembles the privacy page, newest change first', () => {
  const { markdown } = privacyPage([
    { title: 'One', markdown: 'First.\n', changes: [{ date: '2026-12-24', text: 'Started.' }] },
    { title: 'Two', markdown: '\nSecond.', changes: [{ date: '2027-02-01', text: 'Added two.' }] },
    { title: 'Three', markdown: 'Third.' },
  ]);
  expect(markdown).toBe(
    '## One\n\nFirst.\n\n## Two\n\nSecond.\n\n## Three\n\nThird.\n\n## Changes to this page\n\n- 2027-02-01: Added two.\n- 2026-12-24: Started.',
  );
});
