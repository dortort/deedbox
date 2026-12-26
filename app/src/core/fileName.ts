/** A name in Drive can read as a path that leads outside the folder it is unpacked in. */
export function safeFileName(text: string, fallback: string): string {
  const name = text.replace(/[\\/:*?"<>|\p{Cc}]/gu, ' ').trim();
  return /^[. ]*$/.test(name) ? fallback : name;
}
