import { canonicalJson } from '../src/core/json.ts';
import type { Json } from '../src/core/json.ts';
import type { FieldLock } from '../src/vault/fieldLock.ts';

/** Seals nothing. It only checks that a value is opened where it was sealed. */
export function testFieldLock(kid = 'k1'): FieldLock {
  let seals = 0;
  return {
    kid,
    seal: async (scopeId, key, value) => {
      seals += 1;
      const c = btoa(encodeURIComponent(canonicalJson([scopeId, key, value])));
      return { k: kid, n: String(seals), c };
    },
    async open(scopeId, key, { k, c }) {
      const [scope, field, value] = JSON.parse(decodeURIComponent(atob(c))) as Json[];
      if (k !== kid || scope !== scopeId || field !== key) throw new Error('wrong key');
      return value ?? null;
    },
  };
}
