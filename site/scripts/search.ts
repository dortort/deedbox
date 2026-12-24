import MiniSearch from 'minisearch';
import { SEARCH_OPTIONS } from '../searchIndex.ts';
import type { SearchHit } from '../searchIndex.ts';

const form = document.querySelector<HTMLFormElement>('[data-search]');
const input = form?.querySelector('input');
const results = form?.querySelector('[data-results]');
const status = form?.querySelector('[data-status]');

let index: Promise<MiniSearch> | undefined;

async function load(): Promise<MiniSearch> {
  const response = await fetch('/search.json');
  if (!response.ok) throw new Error(`search.json answered ${response.status}`);
  return MiniSearch.loadJSON(await response.text(), SEARCH_OPTIONS);
}

function item({ id, title, summary }: SearchHit): HTMLLIElement {
  const li = document.createElement('li');
  const a = document.createElement('a');
  a.href = id;
  a.textContent = title;
  li.append(a, summary);
  return li;
}

async function show(query: string): Promise<void> {
  if (!input || !results || !status) return;
  if (!query) {
    results.replaceChildren();
    status.textContent = '';
    return;
  }
  try {
    index ??= load();
    const hits = (await index).search(query).slice(0, 8) as unknown as SearchHit[];
    if (input.value.trim() !== query) return;
    results.replaceChildren(...hits.map(item));
    status.textContent = hits.length ? '' : `Nothing found for "${query}".`;
  } catch {
    index = undefined;
    status.textContent = 'Search could not be loaded. Check your connection and try again.';
  }
}

form?.addEventListener('submit', (event) => event.preventDefault());
input?.addEventListener('input', () => void show(input.value.trim()));
