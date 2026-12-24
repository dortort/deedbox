/** Letters that stay whole when accents are taken off, although people type them without. */
const PLAIN: Record<string, string> = {
  æ: 'ae',
  đ: 'd',
  ð: 'd',
  ı: 'i',
  ł: 'l',
  ø: 'o',
  œ: 'oe',
  ß: 'ss',
  þ: 'th',
};

export function split(text: string): string[] {
  return text.split(/[\s\p{P}]+/u);
}

/** The form in which a word is compared: 'Café' and 'cafe' are the same. */
export function fold(word: string): string {
  return word
    .toLowerCase()
    .normalize('NFKD')
    .replaceAll(/[^\p{L}\p{N}]/gu, '')
    .replaceAll(/[æđðıłøœßþ]/g, (letter) => PLAIN[letter] ?? letter);
}

export function words(text: string): string[] {
  return split(text).map(fold).filter(Boolean);
}
