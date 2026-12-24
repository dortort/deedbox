import MiniSearch from 'minisearch';
import type { Options } from 'minisearch';

export interface SearchHit {
  /** The page's URL. */
  id: string;
  title: string;
  summary: string;
}

export interface SearchDocument extends SearchHit {
  headings: string;
  text: string;
}

/** Shared by the build, which writes the index, and the browser, which reads it. */
export const SEARCH_OPTIONS: Options<SearchDocument> = {
  fields: ['title', 'summary', 'headings', 'text'],
  storeFields: ['title', 'summary'],
  searchOptions: { prefix: true, fuzzy: 0.2, boost: { title: 4, headings: 2, summary: 2 } },
};

export function buildIndex(documents: readonly SearchDocument[]): string {
  const index = new MiniSearch(SEARCH_OPTIONS);
  index.addAll(documents);
  return JSON.stringify(index);
}
