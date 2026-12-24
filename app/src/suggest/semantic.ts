import { effect, signal } from '@preact/signals';
import type { SearchDocument } from '../search/documents.ts';
import { findRelated } from '../search/index.ts';
import type { FindRelated } from '../search/index.ts';
import { embedder, loadModel, modelFolder } from './embed.ts';
import type { Embed } from './embed.ts';
import { MODEL, matrixPart, similarity } from './vectors.ts';

/** Below this, two short texts share little more than the language. */
const LEAST = 0.4;
const MOST = 5;
/** Shorter ones are the beginning of a word. */
const SHORTEST_QUERY = 4;

const textOf = ({ title, type, details, keywords, notes, context }: SearchDocument) =>
  [title, type, details, keywords, notes, context].join('\n');

function relatedBy(embed: Embed): FindRelated {
  const vectors = new WeakMap<SearchDocument, Float32Array>();
  const queries = signal<ReadonlyMap<string, Float32Array>>(new Map());
  const asked = new Set<SearchDocument | string>();

  async function ask(query: string, documents: readonly SearchDocument[]): Promise<void> {
    asked.add(query);
    for (const document of documents) asked.add(document);
    const [first, ...others] = await embed([query, ...documents.map(textOf)]);
    others.forEach((vector, i) => vectors.set(documents[i] as SearchDocument, vector));
    if (first) queries.value = new Map([...queries.peek(), [query, first]]);
  }

  return (typed, documents) => {
    const query = typed.trim();
    if (query.length < SHORTEST_QUERY) return [];
    const all = [...documents];
    const missing = all.filter((document) => !asked.has(document));
    if (missing.length > 0 || !asked.has(query)) void ask(query, missing);
    const wanted = queries.value.get(query);
    if (!wanted) return [];
    return all
      .flatMap((document) => {
        const vector = vectors.get(document);
        const score = vector ? similarity(wanted, vector) : 0;
        return score >= LEAST ? [{ id: document.id, score }] : [];
      })
      .toSorted((a, b) => b.score - a.score)
      .slice(0, MOST)
      .map(({ id }) => id);
  };
}

async function isModelStored(): Promise<boolean> {
  if (!('caches' in globalThis)) return false;
  const folder = modelFolder();
  const names = [MODEL.tokenizer, ...Array.from({ length: MODEL.parts }, (_, n) => matrixPart(n))];
  const found = await Promise.all(
    names.map((name) => caches.match(folder + name, { ignoreSearch: true })),
  );
  return found.every(Boolean);
}

let isStarted = false;

/**
 * Lets search find what a query is about once the model is there. Searching never downloads the
 * model: it uses what filing suggestions have put on this device.
 */
export async function startRelated(): Promise<void> {
  if (isStarted) return;
  isStarted = true;
  effect(() => {
    const embed = embedder.value;
    findRelated.value = embed && relatedBy(embed);
  });
  if (await isModelStored()) await loadModel();
}
