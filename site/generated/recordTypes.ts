import { globSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Category, PageType } from '@deedbox/registry';
import type { SitePage } from '../content.ts';

const list = (label: string, items: string[]) =>
  items.length ? [`- **${label}:** ${items.join(', ')}`] : [];

function typeSection(type: PageType, documents: ReadonlyMap<string, string>): string {
  const fields = type.fields.map(({ label, sensitive }) =>
    sensitive ? `${label} (hidden)` : label,
  );
  const lines = [
    ...list('Details', fields),
    ...list(
      'Documents to add',
      type.expects.map((id) => documents.get(id) ?? id),
    ),
    ...list(
      'Reminders',
      type.reminders.map(({ title }) => title),
    ),
  ];
  return [`### ${type.label}`, lines.join('\n')].join('\n\n');
}

export function recordTypesPage(categories: readonly Category[]): SitePage {
  const documents = new Map(
    categories.flatMap((category) => category.documents.map(({ id, label }) => [id, label])),
  );
  const sections = categories
    .filter(({ types }) => types.length > 0)
    .toSorted((a, b) => a.order - b.order)
    .map(({ label, intro, types }) =>
      [`## ${label}`, intro, ...types.map((type) => typeSection(type, documents))].join('\n\n'),
    );
  return {
    path: '/docs/record-types/',
    frontMatter: {
      title: 'Record types',
      section: 'reference',
      order: 100,
      summary: 'Every kind of record, with its details, documents and reminders.',
    },
    markdown: [
      'Deedbox sorts records into categories. Each kind of record suggests the details to fill in and the documents to add. None of them is required. “Hidden” details are covered on the screen until you reveal them.',
      ...sections,
    ].join('\n\n'),
  };
}

/** Read from disk, because the registry's own module needs Vite and the site is built by Node. */
export default (): SitePage[] => {
  const folder = join(import.meta.dirname, '../../registry/categories');
  const categories = globSync('*.json', { cwd: folder }).map(
    (file) => JSON.parse(readFileSync(join(folder, file), 'utf8')) as Category,
  );
  return [recordTypesPage(categories)];
};
