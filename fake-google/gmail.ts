import type { FakeMail } from './index.ts';
import { Pager, flag, hasScope, signedIn, unmodelled, type Answer, type Call } from './call.ts';
import type { User } from './call.ts';
import { ApiError, UnmodelledError, invalid } from './errors.ts';
import type { JsonObject } from './schema.ts';

type Match = (mail: FakeMail, to: string) => boolean;

const notFound = () => new ApiError(404, 'notFound', 'Requested entity was not found.');
const base64url = (data: Uint8Array | string) => Buffer.from(data).toString('base64url');
const BODY = 'See the attachment.';

const addresses = (header: string) =>
  header.split(',').map((a) => (/<([^>]*)>/.exec(a)?.[1] ?? a).trim().toLowerCase());

/** An address matches itself. A domain matches everyone at it and below it. */
const addressed = (header: string, wanted: string) =>
  addresses(header).some(
    (a) =>
      a === wanted ||
      (!wanted.includes('@') && (a.endsWith(`@${wanted}`) || a.endsWith(`.${wanted}`))),
  );

const hidden = (m: FakeMail) => m.labels?.some((l) => l === 'SPAM' || l === 'TRASH') ?? false;

/** Gmail's search box: terms side by side are all needed, `{ }` and OR need one, `-` excludes. */
export function parseSearch(q: string): Match {
  const lexemes =
    q.match(/-?[A-Za-z]+:(?:"[^"]*"|[^\s(){}]+)|-?"[^"]*"|-?[(){}]|[^\s(){}]+/g) ?? [];
  let at = 0;

  const all = (close: string | null): Match => {
    const terms: Match[] = [];
    while (at < lexemes.length && lexemes[at] !== close) {
      if (lexemes[at] === 'OR') {
        at += 1;
        const [left, right] = [terms.pop(), term()];
        if (!left) throw invalid('Invalid search query');
        terms.push((m, to) => left(m, to) || right(m, to));
      } else {
        terms.push(term());
      }
    }
    if (close !== null && lexemes[at++] !== close) throw invalid('Invalid search query');
    return (m, to) => terms.every((t) => t(m, to));
  };
  const any = (): Match => {
    const terms: Match[] = [];
    while (at < lexemes.length && lexemes[at] !== '}') terms.push(term());
    if (lexemes[at++] !== '}') throw invalid('Invalid search query');
    return (m, to) => terms.some((t) => t(m, to));
  };
  const term = (): Match => {
    const lexeme = lexemes[at++];
    if (lexeme === undefined) throw invalid('Invalid search query');
    if (lexeme.startsWith('-') && lexeme.length > 1) {
      at -= 1;
      lexemes[at] = lexeme.slice(1);
      const inner = term();
      return (m, to) => !inner(m, to);
    }
    if (lexeme === '(') return all(')');
    if (lexeme === '{') return any();
    const colon = lexeme.indexOf(':');
    if (colon < 0) throw new UnmodelledError(`Gmail search for the word "${lexeme}"`);
    const name = lexeme.slice(0, colon).toLowerCase();
    const value = lexeme
      .slice(colon + 1)
      .replaceAll('"', '')
      .toLowerCase();
    const seconds = () => {
      if (!/^\d{9,}$/.test(value)) {
        throw new UnmodelledError(`Gmail search by day ("${lexeme}"). Use epoch seconds.`);
      }
      return Number(value) * 1000;
    };
    switch (name) {
      case 'has':
        if (value !== 'attachment') throw new UnmodelledError(`Gmail search "${lexeme}"`);
        return (m) => m.attachments.length > 0;
      case 'filename':
        return (m) =>
          m.attachments.some(({ filename }) => {
            const file = filename.toLowerCase();
            return file === value || file.endsWith(`.${value}`);
          });
      case 'after': {
        const time = seconds();
        return (m) => Date.parse(m.date) >= time;
      }
      case 'before': {
        const time = seconds();
        return (m) => Date.parse(m.date) < time;
      }
      case 'from':
        return (m) => addressed(m.from, value);
      case 'to':
      case 'deliveredto':
        return (m, to) => addressed(m.to ?? to, value);
      case 'subject':
        return (m) => m.subject.toLowerCase().includes(value);
      default:
        throw new UnmodelledError(`Gmail search "${lexeme}"`);
    }
  };
  return all(null);
}

const text = (partId: string, mimeType: string, content: string) => ({
  partId,
  mimeType,
  filename: '',
  headers: [{ name: 'Content-Type', value: `${mimeType}; charset="UTF-8"` }],
  body: { size: content.length, data: base64url(content) },
});

export class Gmail {
  #boxes = new Map<string, FakeMail[]>();
  #attachments = new Map<string, Uint8Array>();
  #issued = 0;
  #pager = new Pager();

  deliver(user: User, mail: FakeMail): void {
    const box = this.#boxes.get(user.permissionId) ?? [];
    this.#boxes.set(user.permissionId, [...box, mail]);
  }

  call(id: string, call: Call): Answer {
    const user = signedIn(call.caller);
    const box = this.#boxes.get(user.permissionId) ?? [];
    if (!['me', user.email].includes(call.path['userId']!)) {
      throw new ApiError(403, 'forbidden', `Delegation denied for ${user.email}`);
    }
    switch (id) {
      case 'users.getProfile':
        return {
          emailAddress: user.email,
          messagesTotal: box.length,
          threadsTotal: box.length,
          historyId: String(box.length + 1),
        };
      case 'users.messages.list':
        return this.#list(call, user, box);
      case 'users.messages.get': {
        const mail = box.find((m) => m.id === call.path['id']);
        if (!mail) throw notFound();
        return this.#message(user, mail, call.query.get('format') ?? 'full');
      }
      case 'users.messages.attachments.get': {
        const { messageId, id: attachment } = call.path;
        const data = this.#attachments.get(`${user.permissionId} ${messageId} ${attachment}`);
        if (!data) throw notFound();
        return { size: data.length, data: base64url(data) };
      }
      default:
        return unmodelled(`gmail.${id}`);
    }
  }

  #list(call: Call, user: User, box: FakeMail[]): JsonObject {
    const q = call.query.get('q');
    if (q && !['gmail.readonly', 'gmail.modify'].some((s) => hasScope(call.caller, s))) {
      throw new ApiError(403, 'forbidden', "Metadata scope does not support 'q' parameter");
    }
    const matches = parseSearch(q ?? '');
    const limits = { standard: 100, max: 500, param: 'maxResults' };
    const { ids, next } = this.#pager.page(call, limits, () =>
      box
        .filter((m) => (flag(call, 'includeSpamTrash') || !hidden(m)) && matches(m, user.email))
        .toSorted((a, b) => Date.parse(b.date) - Date.parse(a.date))
        .map((m) => m.id),
    );
    return {
      // Gmail leaves the key out when nothing matches.
      ...(ids.length > 0 && { messages: ids.map((id) => ({ id, threadId: id })) }),
      resultSizeEstimate: ids.length,
      ...(next !== null && { nextPageToken: next }),
    };
  }

  #message(user: User, mail: FakeMail, format: string): JsonObject {
    const to = mail.to ?? user.email;
    const size = mail.attachments.reduce((sum, a) => sum + a.data.length, BODY.length);
    const base = {
      id: mail.id,
      threadId: mail.id,
      labelIds: mail.labels ?? ['INBOX'],
      snippet: BODY,
      historyId: '1',
      internalDate: String(Date.parse(mail.date)),
      sizeEstimate: size,
    };
    const headers = [
      { name: 'Delivered-To', value: to },
      { name: 'From', value: mail.from },
      { name: 'To', value: to },
      { name: 'Subject', value: mail.subject },
      { name: 'Date', value: new Date(mail.date).toUTCString() },
      { name: 'Message-ID', value: `<${mail.id}@mail.example>` },
    ];
    switch (format) {
      case 'minimal':
        return base;
      case 'metadata':
        return { ...base, payload: { partId: '', mimeType: 'multipart/mixed', headers } };
      case 'full':
        break;
      default:
        return unmodelled(`Gmail format=${format}`);
    }
    const attached = mail.attachments.map((a, i) => {
      // The ID is new on every read, because Gmail does not promise a stable one.
      const attachmentId = `ANGjdJ${(this.#issued += 1)}`;
      this.#attachments.set(`${user.permissionId} ${mail.id} ${attachmentId}`, a.data);
      return {
        partId: String(i + 1),
        mimeType: a.mimeType,
        filename: a.filename,
        headers: [
          { name: 'Content-Type', value: `${a.mimeType}; name="${a.filename}"` },
          { name: 'Content-Disposition', value: `attachment; filename="${a.filename}"` },
        ],
        body: { attachmentId, size: a.data.length },
      };
    });
    return {
      ...base,
      payload: {
        partId: '',
        mimeType: 'multipart/mixed',
        filename: '',
        headers,
        body: { size: 0 },
        parts: [
          {
            partId: '0',
            mimeType: 'multipart/alternative',
            filename: '',
            headers: [],
            body: { size: 0 },
            parts: [text('0.0', 'text/plain', BODY), text('0.1', 'text/html', `<p>${BODY}</p>`)],
          },
          ...attached,
        ],
      },
    };
  }
}
