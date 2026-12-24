/**
 * A name that is safe on any system and inside an archive. In Drive a file can be called anything,
 * also something that reads as a path to a place outside the folder it is unpacked in.
 */
export function safeFileName(text: string, fallback: string): string {
  const name = text.replace(/[\\/:*?"<>|\p{Cc}]/gu, ' ').trim();
  return /^[. ]*$/.test(name) ? fallback : name;
}
