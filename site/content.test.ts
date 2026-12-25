import { afterEach, expect, it, vi } from 'vitest';
import { checkPrivacy } from '../scripts/check-dist.ts';
import { GMAIL_HOST, policyHosts } from '../scripts/csp.ts';
import { render } from './build.ts';
import { isIncluded, parsePage, readContent, readFragments } from './content.ts';
import { changelogPage } from './generated/changelog.ts';
import { recordTypesPage } from './generated/recordTypes.ts';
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

it('makes the changelog page, also before the first release', () => {
  const { markdown } = changelogPage('# Changelog\n\n## v1.0.0\n\n- Escape <b> in names\n');
  expect(markdown).toBe('## v1.0.0\n\n- Escape &lt;b> in names');
  expect(changelogPage(null).markdown).toBe('There is no release yet.');
});

it('describes the record types of the registry, in the order of the app', () => {
  const field = { key: 'number', label: 'Number', kind: 'text', sensitive: true } as const;
  const type = {
    id: 'x.passport',
    label: 'Passport',
    hints: [],
    fields: [field, { key: 'expires', label: 'Expires', kind: 'date' as const }],
    expects: ['scan'],
    reminders: [
      { id: 'r', field: 'expires', title: 'Renew it', notify: [], repeat: 'NONE' as const },
    ],
    connects: [],
    identifiers: [],
  };
  const category = {
    id: 'x',
    folder: '',
    icon: '',
    intro: 'Papers.',
    documents: [{ id: 'scan', label: 'Scan of it', pageTypes: [], hints: [] }],
  };
  const { markdown } = recordTypesPage([
    { ...category, label: 'Empty', order: 0, types: [] },
    { ...category, label: 'Later', order: 2, types: [type] },
    { ...category, label: 'People', order: 1, types: [type] },
  ]);
  expect(markdown).not.toContain('Empty');
  expect(markdown).toContain(
    '## People\n\nPapers.\n\n### Passport\n\n- **Details:** Number (hidden), Expires\n- **Documents to add:** Scan of it\n- **Reminders:** Renew it\n\n## Later',
  );
});

it('leaves the text of a switch that is off out of the privacy page', () => {
  const root = import.meta.dirname;
  const titles = () => readFragments(root).map(({ title }) => title);
  vi.stubEnv('VITE_GMAIL_IMPORT', 'off');
  vi.stubEnv('VITE_CALENDAR', 'off');
  const without = titles();
  vi.stubEnv('VITE_CALENDAR', 'on');
  expect(titles().filter((title) => !without.includes(title))).toEqual(['Google Calendar']);
  expect(without).toContain('Your Google account');
});

it('speaks of Google Calendar only where it is on, except to those who host a copy', () => {
  const speaking = () =>
    [...readContent(import.meta.dirname), ...readFragments(import.meta.dirname)]
      .filter(({ markdown }) => /calendar/i.test(markdown))
      .map((one) => ('path' in one ? one.path : one.title));
  vi.stubEnv('VITE_CALENDAR', 'off');
  expect(speaking()).toEqual(['/docs/self-hosting/']);
  vi.stubEnv('VITE_CALENDAR', 'on');
  expect(speaking()).toEqual(
    expect.arrayContaining(['/docs/calendar-reminders/', 'Google Calendar']),
  );
});

it.each([
  { scope: '', files: 'drive.file' },
  { scope: 'drive.file', files: 'drive.file' },
  { scope: 'drive', files: 'drive' },
])('names what a build with the Drive scope "$scope" asks for and reaches', ({ scope, files }) => {
  vi.stubEnv('VITE_DRIVE_SCOPE', scope);
  vi.stubEnv('VITE_CALENDAR', 'on');
  vi.stubEnv('VITE_GMAIL_IMPORT', 'on');
  const { html } = render(privacyPage(readFragments(import.meta.dirname)).markdown);
  const scopes = [
    files,
    'drive.appdata',
    'drive.install',
    'calendar.app.created',
    'gmail.readonly',
  ];
  const problems = checkPrivacy(
    html,
    policyHosts({ gmailHost: GMAIL_HOST, aiEndpoint: null }),
    scopes.map((name) => `https://www.googleapis.com/auth/${name}`),
  );
  expect(problems).toEqual([]);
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
