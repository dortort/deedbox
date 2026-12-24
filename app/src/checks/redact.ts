import type { Json } from '../core/json.ts';

const EMAIL = /[^\s"'<>()[\],;:]+@[^\s"'<>()[\],;:]+\.[^\s"'<>()[\],;:]+/g;
const URLS = /https?:\/\/[^\s"'<>]+/g;
/** Drive's IDs, tokens and checksums. A long word without a digit is a reason that Google gave. */
const ID = /(?<![\w-])(?=[\w-]*\d)[\w-]{20,}(?![\w-])/g;

const escape = (text: string) => text.replaceAll(/[.*+?^${}()|[\]\\]/g, String.raw`\$&`);

function redactText(text: string, names: readonly string[]): string {
  let left = text.replaceAll(URLS, '[link]').replaceAll(EMAIL, '[address]');
  // The longest first, or a first name would break up the full one.
  for (const name of names.toSorted((a, b) => b.length - a.length)) {
    const whole = new RegExp(`(?<![\\p{L}\\p{N}])${escape(name)}(?![\\p{L}\\p{N}])`, 'giu');
    left = left.replaceAll(whole, '[removed]');
  }
  return left.replaceAll(ID, '[ID]');
}

/** The same value without what could tell who somebody is. `personal` are names and words to look for. */
export function redact<T extends Json>(value: T, personal: readonly string[]): T {
  const names = personal.map((name) => name.trim()).filter((name) => name.length > 1);
  const walk = (node: Json): Json => {
    if (typeof node === 'string') return redactText(node, names);
    if (Array.isArray(node)) return node.map(walk);
    if (typeof node === 'object' && node !== null) {
      return Object.fromEntries(
        Object.entries(node).map(([key, member]) => [redactText(key, names), walk(member)]),
      );
    }
    return node;
  };
  return walk(value) as T;
}
