import { b64url } from '../core/crypto.ts';
import type { Bytes } from '../core/crypto.ts';
import type { Http } from './http.ts';

export interface GmailPart {
  /** Never changes, unlike the ID of the attachment. */
  partId?: string;
  mimeType?: string;
  filename?: string;
  headers?: { name: string; value: string }[];
  body?: { attachmentId?: string; size?: number; data?: string };
  parts?: GmailPart[];
}

export interface GmailMessage {
  id: string;
  /** When Google received it, in ms. */
  internalDate: string;
  labelIds?: string[];
  payload?: GmailPart;
}

/** The mailbox of one account. The permission allows reading only. */
export interface Gmail {
  address(): Promise<string>;
  /** IDs of the mails that match, the newest first. */
  search(query: string): Promise<string[]>;
  message(id: string): Promise<GmailMessage>;
  attachment(messageId: string, attachmentId: string): Promise<Bytes>;
}

const API = 'https://gmail.googleapis.com/gmail/v1/users/me';
const PAGE = 500;
/** An attachment arrives in one answer, and a slow line may need minutes for it. */
const ATTACHMENT_MS = 5 * 60_000;

export function createGmail(o: {
  http: Pick<Http, 'json'>;
  token: string;
  signal?: AbortSignal;
}): Gmail {
  const { http, token, signal } = o;
  const get = <T>(
    path: string,
    r: { query?: Record<string, string | number | undefined>; timeoutMs?: number } = {},
  ) => http.json<T>({ url: `${API}/${path}`, token, ...(signal && { signal }), ...r });

  return {
    async address() {
      return (await get<{ emailAddress: string }>('profile')).emailAddress.toLowerCase();
    },

    async search(q) {
      const ids: string[] = [];
      let pageToken: string | undefined;
      do {
        const page: { messages?: { id: string }[]; nextPageToken?: string } = await get(
          'messages',
          { query: { q, maxResults: PAGE, pageToken } },
        );
        ids.push(...(page.messages ?? []).map(({ id }) => id));
        pageToken = page.nextPageToken;
      } while (pageToken);
      return ids;
    },

    message: (id) => get(`messages/${encodeURIComponent(id)}`, { query: { format: 'full' } }),

    async attachment(messageId, attachmentId) {
      const path = `messages/${encodeURIComponent(messageId)}/attachments/${encodeURIComponent(attachmentId)}`;
      return b64url.decode((await get<{ data: string }>(path, { timeoutMs: ATTACHMENT_MS })).data);
    },
  };
}
