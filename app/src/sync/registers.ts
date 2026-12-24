import { canonicalJson } from '../core/json.ts';
import type { Json } from '../core/json.ts';
import type { Register } from '../vault/formats.ts';

type Node = Json | undefined;
type JsonObject = { [key: string]: Json };

const TOMBSTONE_LIFE = 90 * 86_400_000;

function isObject(node: Node): node is JsonObject {
  return typeof node === 'object' && node !== null && !Array.isArray(node);
}

export function isRegister(node: Node): node is JsonObject & { t: string; by: string } {
  return isObject(node) && typeof node['t'] === 'string' && typeof node['by'] === 'string';
}

/** Any fixed order works, as long as it is total: that is what keeps the merge associative. */
function rank(node: Node): number {
  if (node === undefined) return 0;
  if (!isObject(node)) return 1;
  return isRegister(node) ? 3 : 2;
}

function greater<T extends Json>(a: T, b: T): T {
  return canonicalJson(a) >= canonicalJson(b) ? a : b;
}

function later<T extends { t: string; by: string } & JsonObject>(a: T, b: T): T {
  if (a.t !== b.t) return a.t > b.t ? a : b;
  if (a.by !== b.by) return a.by > b.by ? a : b;
  return greater(a, b);
}

/** Own keys only, and defined rather than assigned: a document can hold a key named __proto__. */
function member(node: JsonObject, key: string): Node {
  return Object.hasOwn(node, key) ? node[key] : undefined;
}

function mergeObjects(a: JsonObject, b: JsonObject, atRoot: boolean): JsonObject {
  const merged: [string, Json][] = [];
  for (const key of new Set([...Object.keys(a), ...Object.keys(b)])) {
    const [mine, theirs] = [member(a, key), member(b, key)];
    const value =
      atRoot && key === 'schema' && typeof mine === 'number' && typeof theirs === 'number'
        ? Math.max(mine, theirs)
        : mergeNodes(mine, theirs, false);
    if (value !== undefined) merged.push([key, value]);
  }
  return Object.fromEntries(merged);
}

function mergeNodes(a: Node, b: Node, atRoot: boolean): Node {
  if (rank(a) !== rank(b)) return rank(a) > rank(b) ? a : b;
  if (a === undefined || b === undefined) return undefined;
  if (isRegister(a) && isRegister(b)) return later(a, b);
  if (isObject(a) && isObject(b)) return mergeObjects(a, b, atRoot);
  return greater(a, b);
}

/** Commutative, associative and idempotent, so clients that saw the same edits hold the same document. */
export function merge(a: Json | undefined, b: Json | undefined): Json | undefined {
  return mergeNodes(a, b, true);
}

/** Whether merging `patch` into `doc` would change nothing. */
export function covers(doc: Json | undefined, patch: Json | undefined): boolean {
  return canonicalJson(merge(doc, patch)) === canonicalJson(doc);
}

export function live<T>(map: Record<string, Register<T>>): Record<string, Register<T>> {
  return Object.fromEntries(Object.entries(map).filter(([, register]) => !register.del));
}

/**
 * Removes map entries deleted more than 90 days ago, except those that `keep` has too. A deleted
 * register at the root stays.
 */
export function purge(doc: Json, now: number, keep?: Json): Json {
  const oldest = new Date(now - TOMBSTONE_LIFE).toISOString();
  const walk = (node: Json, kept: Node, depth: number): Json => {
    if (!isObject(node) || isRegister(node)) return node;
    const entries = Object.entries(node).flatMap(([key, value]): [string, Json][] => {
      const same = isObject(kept) ? member(kept, key) : undefined;
      const isDeleted = isRegister(value) && value['del'] === true;
      if (depth > 0 && isDeleted && value.t < oldest && !same) return [];
      return [[key, walk(value, same, depth + 1)]];
    });
    return Object.fromEntries(entries);
  };
  return walk(doc, keep, 0);
}

export function registerAt(doc: Json | undefined, path: string[]): Register | undefined {
  let node: Node = doc;
  for (const key of path) {
    if (!isObject(node) || isRegister(node)) return undefined;
    node = member(node, key);
  }
  return isRegister(node) ? (node as unknown as Register) : undefined;
}

export function* registers(
  doc: Json | undefined,
  path: string[] = [],
): Iterable<[string[], Register]> {
  if (isRegister(doc)) yield [path, doc as unknown as Register];
  else if (isObject(doc)) {
    for (const [key, value] of Object.entries(doc)) yield* registers(value, [...path, key]);
  }
}
