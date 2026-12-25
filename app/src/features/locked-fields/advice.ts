import { lengthOf, MIN_PASSPHRASE } from '../../vault/fieldLockKeys.ts';
import type { AccessDoc } from '../../vault/formats.ts';
import type { OpenVault } from '../../vault/open.ts';
import { t } from './strings.ts';

/** Fewer different signs than this cannot be several words. */
const FEW_SIGNS = 7;
/** Shorter words are in too many others. */
const SHORT_WORD = 4;

const wordsOf = (text: string): string[] => text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];

/** What somebody who knows the household would try first. */
export function namesIn({ model }: OpenVault): string[] {
  const members = Object.values(model.system<AccessDoc>('access').value?.members ?? {});
  const people = members.map(({ v }) => `${v?.name ?? ''} ${v?.email.split('@')[0] ?? ''}`);
  const titles = [...model.pages.value.values()]
    .filter(({ category }) => category === 'family')
    .map(({ title }) => title);
  const words = [model.vault.value?.name.v ?? '', ...people, ...titles].flatMap(wordsOf);
  return [...new Set(words)].filter((word) => word.length >= SHORT_WORD);
}

const isRepetitive = (passphrase: string): boolean => {
  const text = passphrase.toLowerCase();
  const words = wordsOf(text);
  // The whole of it is one piece over and over.
  if (/^(.+?)\1+$/su.test(text.replaceAll(/\s+/g, ''))) return true;
  return new Set(text).size < FEW_SIGNS || (words.length > 2 && new Set(words).size < 3);
};

export const missingSigns = (passphrase: string): number =>
  Math.max(MIN_PASSPHRASE - lengthOf(passphrase), 0);

/** Null when there is nothing to say against it. Only a short one is refused. */
export function adviceOn(passphrase: string, names: readonly string[]): string | null {
  const missing = missingSigns(passphrase);
  if (missing > 0) return t('adviceShort', { n: missing });
  if (isRepetitive(passphrase)) return t('adviceRepeats');
  const words = wordsOf(passphrase);
  // Among many other words a name does no harm.
  const others = words.filter((word) => !names.includes(word));
  return others.length < words.length && others.length < 4 ? t('adviceNames') : null;
}
