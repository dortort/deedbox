import { docType, registry } from '@deedbox/registry';
import type { DocType, PageType } from '@deedbox/registry';
import MiniSearch from 'minisearch';
import type { Candidate } from '../pipeline/types.ts';
import { fold, split } from '../search/words.ts';
import type { Embed } from './embed.ts';
import { similarity } from './vectors.ts';

/** Two candidates closer than this are for the person to decide between. */
const MARGIN = 0.1;
/** What shared words add at most, and what a record found by its number adds. */
const NUDGE = 0.1;
/** How much of the similarity comes from the types of record that a type of document belongs to. */
const RECORD_SHARE = 0.2;
/** Below this the text is about something the registry has no type for. */
const LEAST = 0.3;
/** Below this a type is only the least bad one, however far behind the others are. */
const LIKELY = 0.45;

const documentTypes = registry.categories.flatMap(({ documents }) => documents);
const recordTypes = registry.categories.flatMap(({ types }) => types);

const describe = ({ label, hints }: DocType | PageType) => `${label}: ${hints.join(', ')}`;

function wordIndex(types: readonly (DocType | PageType)[]): MiniSearch {
  const index = new MiniSearch<{ id: string; text: string }>({
    fields: ['text'],
    tokenize: split,
    processTerm: (term) => fold(term) || null,
  });
  index.addAll(types.map((type) => ({ id: type.id, text: describe(type) })));
  return index;
}

const documentWords = wordIndex(documentTypes);
const recordWords = wordIndex(recordTypes);

/** How well the words of a text fit each type, from 0 to 1 for the best. */
function byWords(index: MiniSearch, text: string): (id: string) => number {
  const found = index.search(text, { combineWith: 'OR' });
  const most = found[0]?.score ?? 1;
  const scores = new Map(found.map(({ id, score }) => [id as string, score / most]));
  return (id) => scores.get(id) ?? 0;
}

type TypeVectors = ReadonlyMap<string, Float32Array>;
const typeVectors = new WeakMap<Embed, Promise<TypeVectors>>();

function vectorsOfTypes(embed: Embed): Promise<TypeVectors> {
  let vectors = typeVectors.get(embed);
  if (!vectors) {
    const types = [...documentTypes, ...recordTypes];
    vectors = embed(types.map(describe)).then(
      (all) => new Map(all.map((vector, i) => [types[i]?.id ?? '', vector])),
    );
    typeVectors.set(embed, vectors);
  }
  return vectors;
}

/** Numbers say nothing about the subject, and scans are full of them. */
export const withoutNumbers = (text: string) => text.replaceAll(/\p{N}+/gu, ' ');

const anchors = documentTypes.flatMap(({ id, anchors: patterns = [] }) =>
  patterns.map((pattern) => ({ id, pattern: new RegExp(pattern, 'i') })),
);

const byScore = (a: Candidate<string>, b: Candidate<string>) => b.score - a.score;

export interface Ranking {
  /** Types of documents, the best first. Empty when nothing fits. */
  documents: Candidate<string>[];
  /** How well each type of record fits. */
  records: ReadonlyMap<string, number>;
  /** Null without the model. */
  vector: Float32Array | null;
}

/** A phrase that settles the type counts in full where a document has its heading. */
const HEADING = 300;

function anchorsIn(texts: readonly string[]): ReadonlyMap<string, number> {
  const found = new Map<string, number>();
  for (const { id, pattern } of anchors) {
    // Elsewhere a letter may only mention the policy or the passport it is about.
    const weights = texts.map((text) => {
      const at = text.search(pattern);
      if (at < 0) return 0;
      return at < HEADING ? 1 : 0.5;
    });
    found.set(id, Math.max(found.get(id) ?? 0, ...weights));
  }
  return found;
}

/**
 * `texts` are the name of the file and its first pages. `known` has the types of the records whose
 * number stands in them.
 */
export async function rankTypes(
  texts: readonly string[],
  embed: Embed | null,
  known: ReadonlySet<string> = new Set(),
): Promise<Ranking> {
  const lines = texts.map((text) => text.replaceAll(/\s+/g, ' ').trim());
  const all = lines.join(' ');
  const [vector = null] = embed ? await embed([withoutNumbers(all)]) : [];
  const vectors = embed && (await vectorsOfTypes(embed));
  const likeness = (id: string) => {
    const other = vectors?.get(id);
    return vector && other ? similarity(vector, other) : 0;
  };

  const recordsByWords = byWords(recordWords, all);
  const records = new Map(
    recordTypes.map(({ id }) => [id, likeness(id) + NUDGE * recordsByWords(id)]),
  );
  const settled = anchorsIn(lines);
  const documentsByWords = byWords(documentWords, all);
  const documents = documentTypes.map(({ id, pageTypes }) => {
    const like =
      (1 - RECORD_SHARE) * likeness(id) + RECORD_SHARE * Math.max(...pageTypes.map(likeness));
    const isKnown = pageTypes.some((type) => known.has(type));
    const hints = NUDGE * documentsByWords(id) + (isKnown ? NUDGE : 0);
    return { id, score: (settled.get(id) ?? 0) + like + hints };
  });
  const ranked = documents.filter(({ score }) => score > 0).toSorted(byScore);
  const isAbove = (ranked[0]?.score ?? 0) >= (embed ? LEAST : 0);
  return { documents: isAbove ? ranked : [], records, vector };
}

/** The type of record a document starts, among those it can belong to. */
export function bestRecordType(ranking: Ranking, documentType: string): string | null {
  const types = docType(documentType)?.pageTypes ?? [];
  const [best] = types.map((id) => ({ id, score: ranking.records.get(id) ?? 0 })).toSorted(byScore);
  return best?.id ?? null;
}

/** What to offer: the best one when it is clearly ahead, and otherwise three to choose from. */
export function choicesOf(all: readonly Candidate<string>[]): Candidate<string>[] {
  const [first, second] = all;
  const isClear = first !== undefined && first.score - (second?.score ?? 0) >= MARGIN;
  return all.slice(0, isClear ? 1 : 3);
}

/** The same for types, where the best must also fit well enough to be the only answer. */
export function typeChoicesOf({ documents, vector }: Ranking): Candidate<string>[] {
  const isLikely = vector === null || (documents[0]?.score ?? 0) >= LIKELY;
  return isLikely ? choicesOf(documents) : documents.slice(0, 3);
}
