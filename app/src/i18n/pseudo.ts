export const PSEUDO_LOCALE = 'en-XA';

const plain = 'aceinosuyzACEINOSUYZ';
const accented = 'áçéíñóšúýžÁÇÉÍÑÓŠÚÝŽ';
const accents = new Map(Array.from(plain, (letter, i) => [letter, accented.charAt(i)]));

/** Accents make untranslated text visible to a person, the brackets make it visible to a test. */
export function pseudo(text: string): string {
  const parts = text.split(/(\{\w+\})/);
  const marked = parts.map((part, i) =>
    i % 2 ? part : part.replace(/[a-z]/gi, (letter) => accents.get(letter) ?? letter),
  );
  return `[${marked.join('')}]`;
}
