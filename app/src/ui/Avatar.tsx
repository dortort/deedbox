import type { VNode } from 'preact';
import styles from './Avatar.module.css';

const TONES = 6;

function initials(name: string): string {
  const words = name.trim().split(/\s+/);
  const ends = words.length > 1 ? [words[0], words.at(-1)] : [words[0]];
  return ends
    .map((word) => Array.from(word ?? '')[0] ?? '')
    .join('')
    .toLocaleUpperCase();
}

function toneOf(name: string): number {
  let sum = 0;
  for (const letter of name) sum = (sum * 31 + (letter.codePointAt(0) ?? 0)) % 9973;
  return sum % TONES;
}

/** Decorative: the name always stands beside it or names the control around it. */
export function Avatar(p: { name: string; size?: 'medium' | 'large' }): VNode {
  return (
    <span
      class={`${styles.avatar} ${styles[p.size ?? 'medium']} ${styles[`tone${toneOf(p.name)}`]}`}
      aria-hidden="true"
    >
      {initials(p.name) || '?'}
    </span>
  );
}
