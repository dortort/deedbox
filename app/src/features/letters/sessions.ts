import type { OpenVault } from '../../vault/open.ts';
import type { Letter } from './letter.ts';

/**
 * The letters of the open household. They outlive their screen, so that what could not be saved
 * is still there when somebody comes back.
 */
const sessions = new Map<string, Letter>();

export async function letterFor(
  v: OpenVault,
  pageId: string,
  fileId: string | null,
): Promise<Letter> {
  const key = `${pageId}/${fileId ?? ''}`;
  const { createLetter } = await import('./letter.ts');
  const letter = sessions.get(key) ?? createLetter(v, pageId, fileId);
  sessions.set(key, letter);
  if (!letter.isUnsaved()) await letter.load();
  return letter;
}

export function hasUnsaved(): boolean {
  return [...sessions.values()].some((letter) => letter.isUnsaved());
}

export function closeLetters(): void {
  for (const letter of sessions.values()) letter.close();
  sessions.clear();
}
