const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export const sameEmail = (a: string, b: string): boolean =>
  a.trim().toLowerCase() === b.trim().toLowerCase();

/** The address that somebody has typed, or null when it is none. */
export function emailOf(text: string): string | null {
  const email = text.trim();
  return EMAIL.test(email) ? email : null;
}
