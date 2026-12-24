import { words } from '../search/words.ts';
import type { Embed } from './embed.ts';

const DIMS = 4096;

/** Stands in for the model: texts are as similar as the words they share. */
export function sharedWords(): Embed {
  const numbers = new Map<string, number>();
  const numberOf = (word: string) => {
    const number = numbers.get(word) ?? numbers.size;
    numbers.set(word, number);
    return number;
  };
  return async (texts) =>
    texts.map((text) => {
      const vector = new Float32Array(DIMS);
      for (const word of words(text)) vector[numberOf(word) % DIMS] = 1;
      const length = Math.hypot(...vector) || 1;
      return vector.map((value) => value / length);
    });
}
