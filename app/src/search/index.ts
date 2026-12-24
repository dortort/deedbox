import { signal } from '@preact/signals';
import type { Signal } from '@preact/signals';
import MiniSearch from 'minisearch';
import type { Model, Page, VaultFile } from '../vault/model.ts';
import type { OpenVault } from '../vault/open.ts';
import { fileDocument, pageDocument } from './documents.ts';
import type { SearchDocument } from './documents.ts';
import { fold, split } from './words.ts';

export type SearchResult = { kind: 'page'; page: Page } | { kind: 'file'; file: VaultFile };

export interface SearchIndex {
  /** The best first. Reads the model as signals, so whoever calls it follows every change. */
  search(query: string): SearchResult[];
  toJSON(): unknown;
}

/**
 * The documents that are about the same thing as a query in other words, the best first. It reads
 * signals, so a search follows when more is known.
 */
export type FindRelated = (query: string, documents: Iterable<SearchDocument>) => string[];

/** Null until there is something that can tell. */
export const findRelated: Signal<FindRelated | null> = signal(null);

const BOOST = { title: 8, type: 3, details: 2, keywords: 2, notes: 1, context: 0.5 };
function isSame(a: SearchDocument | undefined, b: SearchDocument): boolean {
  return a !== undefined && Object.entries(b).every(([key, v]) => a[key as keyof typeof a] === v);
}

function isArchived(found: SearchResult): boolean {
  return found.kind === 'page' && found.page.doc.archived.v === true;
}

function createIndex(model: Model): SearchIndex {
  const mini = new MiniSearch<SearchDocument>({
    fields: Object.keys(BOOST),
    tokenize: split,
    processTerm: (term) => fold(term) || null,
  });
  const known = new Map<string, SearchDocument>();
  let seen: { pages?: unknown; files?: unknown } = {};

  function catchUp(): void {
    const pages = model.pages.value;
    const files = model.files.value;
    if (seen.pages === pages && seen.files === files) return;
    seen = { pages, files };
    const documents = [
      ...Array.from(pages.values(), pageDocument),
      ...Array.from(files.values(), (file) => fileDocument(file, pages.get(file.pageId ?? ''))),
    ];
    const gone = new Set(known.keys());
    for (const document of documents) {
      gone.delete(document.id);
      const before = known.get(document.id);
      if (isSame(before, document)) continue;
      // Not `replace`, which leaves the old words in the index for a while.
      if (before) mini.remove(before);
      mini.add(document);
      known.set(document.id, document);
    }
    for (const id of gone) {
      const before = known.get(id);
      if (before) mini.remove(before);
      known.delete(id);
    }
  }

  function resultOf(id: string): SearchResult[] {
    const [kind, key = ''] = id.split(/\/(.*)/s);
    if (kind === 'page') {
      const page = model.pages.value.get(key);
      return page ? [{ kind, page }] : [];
    }
    const file = model.files.value.get(key);
    return file ? [{ kind: 'file', file }] : [];
  }

  return {
    search(query) {
      catchUp();
      const lexical = mini
        .search(query, {
          boost: BOOST,
          combineWith: 'AND',
          prefix: true,
          // One digit off is another year or another number, not a slip.
          fuzzy: (term) => (term.length > 3 && !/\d/.test(term) ? 0.25 : false),
        })
        .map(({ id }) => id as string);
      const related = findRelated.value?.(query, known.values()) ?? [];
      const found = [...new Set([...lexical, ...related])].flatMap(resultOf);
      return [...found.filter((one) => !isArchived(one)), ...found.filter(isArchived)];
    },
    toJSON: () => mini.toJSON(),
  };
}

const indexes = new WeakMap<Model, SearchIndex>();

/** One per open household, filled when somebody first searches. It lives in memory only. */
export function searchIndex({ model }: Pick<OpenVault, 'model'>): SearchIndex {
  let index = indexes.get(model);
  if (!index) {
    indexes.set(model, (index = createIndex(model)));
    void import('../suggest/semantic.ts').then(({ startRelated }) => startRelated());
  }
  return index;
}
