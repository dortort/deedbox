// Everything that depends on how Gmail builds its pages.
import { GMAIL_ORIGIN } from './origins.ts';

export interface Attachment {
  name: string;
  type: string;
  url: string;
}

function decoded(text: string): string {
  try {
    return decodeURIComponent(text);
  } catch {
    return text;
  }
}

/** Reads `type:name:address`, the form in which Gmail offers an attachment for dragging. */
export function parseAttachment(value: string): Attachment | null {
  const [, type = '', name = '', url = ''] = /^([^:]*):(.*):(https:\/\/.*)$/s.exec(value) ?? [];
  // Whatever the email itself says must not make the extension fetch from anywhere else.
  if (!name || !URL.canParse(url) || new URL(url).origin !== GMAIL_ORIGIN) return null;
  return { name: decoded(name), type, url };
}

/** The attachments of the values found in a page, each once. */
export function parseAttachments(values: readonly string[]): Attachment[] {
  const found = values.flatMap((value) => parseAttachment(value) ?? []);
  return [...new Map(found.map((attachment) => [attachment.url, attachment])).values()];
}

/** Runs in the page, so it can use nothing from around it. */
export function findInPage(): string[] {
  // Gmail keeps the emails that were open before in the page, hidden.
  return [...document.querySelectorAll('[download_url]')]
    .filter((element) => element.checkVisibility())
    .map((element) => element.getAttribute('download_url') ?? '');
}

export type Fetched = { type: string; data: string } | { problem: 'blocked' | 'failed' };

/**
 * Runs in the page of Gmail, or in the extension for an address that the page may not read. So it
 * can use nothing from around it either.
 */
export async function fetchAttachment(url: string): Promise<Fetched> {
  let response: Response;
  try {
    // oxlint-disable-next-line no-restricted-globals -- not a call to an API of Google: it follows a link of the page
    response = await fetch(url, { credentials: 'include' });
  } catch {
    return { problem: 'blocked' };
  }
  if (!response.ok) return { problem: 'failed' };
  const blob = await response.blob();
  const data = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.addEventListener('load', () => resolve(reader.result as string));
    reader.addEventListener('error', () => reject(reader.error ?? new Error('failed')));
    reader.readAsDataURL(blob);
  });
  return { type: blob.type, data: data.slice(data.indexOf(',') + 1) };
}

/** After a session has ended, Google answers with a page to sign in instead of the file. */
export function isSignInPage(answered: string, { type }: Attachment): boolean {
  return answered.startsWith('text/html') && !type.startsWith('text/html');
}
