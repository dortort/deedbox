import { categoryOf, docType } from '@deedbox/registry';
import { nextOccurrence } from '../core/dates.ts';
import { harmless } from '../ai/prompt.ts';
import { fieldsOf, valueText } from '../forms/values.ts';
import { DocumentError } from '../preview/problem.ts';
import { sizeOf } from '../preview/download.ts';
import type { DocText, ReadDocument } from '../pipeline/types.ts';
import { searchIndex } from '../search/index.ts';
import { live } from '../sync/registers.ts';
import { openContent } from '../vault/content.ts';
import { readField } from '../vault/fieldLock.ts';
import { missingDocuments } from '../vault/missing.ts';
import type { Page, VaultFile } from '../vault/model.ts';
import type { OpenVault } from '../vault/open.ts';
import { connectionsOf } from '../vault/ops/connections.ts';
import { readTags } from '../vault/tags.ts';
import { HIDDEN, hide, hideNumbers, secretsOf } from './hidden.ts';
import type { Citation } from './types.ts';

export const TOOLS = ['search', 'get_page', 'read_file', 'list_gaps'] as const;
export type Tool = (typeof TOOLS)[number];

export interface Call {
  tool: Tool;
  argument: string;
  /** For `read_file`, where to start. */
  page: number;
}

export interface Tools {
  /** What a model is told, in at most `room` characters. It changes nothing in the household. */
  run(call: Call, room: number): Promise<string>;
  /** Null for something that no tool has returned. */
  cite(id: string, page: number): Citation | null;
  knows(id: string): boolean;
}

/** One line for the model, with what may be cited once it has seen that line. */
interface Line {
  text: string;
  ids?: string[];
}

const MOST_RESULTS = 12;
/** What `readDocument` takes. Without this, a longer file would be downloaded in vain. */
const MAX_BYTES = 50 * 1024 ** 2;
const CUT = '(There is more than fits here.)';

const oneLine = (text: string) => text.replaceAll(/\s+/g, ' ').trim();
const line = (parts: readonly (string | null | undefined)[], ids: string[] = []): Line => ({
  text: parts.filter(Boolean).join(' | '),
  ids,
});

/** Papers about passwords and codes are secrets as a whole. */
function isSecret(v: OpenVault, file: VaultFile): boolean {
  const page = v.model.pages.peek().get(file.pageId ?? '');
  return (page?.category ?? readTags(file.item.appProperties)?.cat) === 'passwords';
}

function covered(text: string, page: Page | undefined): string {
  const rest = hideNumbers(text);
  return page ? hide(rest, secretsOf(page)) : rest;
}

function aboutPage(page: Page): Line {
  const category = categoryOf(page.type?.id ?? '')?.label;
  const state = page.doc.archived.v ? 'archived' : null;
  const title = covered(oneLine(page.title), page);
  return line([`record ${page.id}`, title, page.type?.label, category, state], [page.id]);
}

function detailsOf(page: Page): Line[] {
  const { declared, other } = fieldsOf(page.type, page.doc);
  return [...declared, ...other].flatMap((def) => {
    const read = readField(page, def.key);
    if (read.state === 'empty') return [];
    const isShown = read.state === 'value' && !def.sensitive;
    return [{ text: `${def.label}: ${isShown ? valueText(def, read.v) : HIDDEN}` }];
  });
}

export function createTools(
  v: OpenVault,
  o: { read: ReadDocument; signal: AbortSignal; known: Iterable<string> },
): Tools {
  const { model } = v;
  const known = new Set(o.known);
  const texts = new Map<string, Promise<DocText>>();
  /** The pages of each file that the model has seen. */
  const seen = new Map<string, Set<number>>();

  const pageOf = (id: string | null) => model.pages.peek().get(id ?? '');

  function aboutFile(file: VaultFile): Line {
    const { entry, id, item, pageId, status } = file;
    const page = pageOf(pageId);
    const place = status === 'inbox' ? 'in the Inbox, not filed yet' : null;
    const shown = (text: string) => covered(oneLine(text), page);
    return line(
      [
        `file ${id}`,
        shown(item.name),
        docType(entry?.docType ?? '')?.label,
        page ? `of record ${page.id} (${shown(page.title)})` : place,
        isSecret(v, file) ? null : shown(entry?.summary ?? ''),
      ],
      page ? [id, page.id] : [id],
    );
  }

  function fit(lines: readonly Line[], room: number): string {
    const kept: string[] = [];
    let left = room - CUT.length - 1;
    for (const { text, ids = [] } of lines) {
      const safe = harmless(text);
      if (safe.length + 1 > left) {
        kept.push(CUT);
        break;
      }
      left -= safe.length + 1;
      kept.push(safe);
      for (const id of ids) known.add(id);
    }
    return kept.join('\n');
  }

  function search(query: string): Line[] {
    const found = searchIndex(v).search(query);
    if (found.length === 0) return [{ text: 'Nothing found. Try fewer or other words.' }];
    const first = found.slice(0, MOST_RESULTS);
    const more = `The best ${MOST_RESULTS} of ${found.length}:`;
    return [
      ...(first.length < found.length ? [{ text: more }] : []),
      ...first.map((one) => (one.kind === 'page' ? aboutPage(one.page) : aboutFile(one.file))),
    ];
  }

  function getPage(id: string): Line[] {
    const page = pageOf(id);
    if (!page) return [{ text: 'There is no such record.' }];
    const { doc } = page;
    const notes = page.category === 'passwords' ? HIDDEN : doc.notes.v;
    const numbers = live(doc.accountNumbers);
    const accounts = Object.entries(live(doc.accounts)).flatMap(([key, { v: account }]) => {
      if (!account) return [];
      const { name, notes: about, serviceType } = account;
      const number = numbers[key] && `number ${HIDDEN}`;
      return [line([`Account: ${name}`, serviceType, number, oneLine(about)])];
    });
    const reminders = Object.entries(live(doc.reminders)).flatMap(([key, { v: reminder }]) => {
      if (!reminder) return [];
      const { due, repeat, title } = reminder;
      const next = nextOccurrence(due, repeat, doc.reminderState[key]?.v?.doneThrough ?? null);
      return next === null ? [] : [{ text: `Reminder on ${next}: ${title}` }];
    });
    const connected = [...connectionsOf(model.pages.peek(), id)].flatMap(
      ([otherId, connection]) => {
        const other = pageOf(otherId);
        if (!other || !connection) return [];
        const about = aboutPage(other);
        return [
          {
            ...about,
            text: `Connected${connection.label ? ` (${connection.label})` : ''}: ${about.text}`,
          },
        ];
      },
    );
    const files = [...model.files.peek().values()].filter(
      (file) => file.pageId === id || live(doc.files)[file.id] !== undefined,
    );
    const own: Line[] = [
      ...detailsOf(page),
      ...(doc.notes.v ? [{ text: `Notes: ${notes}` }] : []),
      ...accounts,
      ...reminders,
    ];
    return [
      aboutPage(page),
      ...own.map((one) => ({ ...one, text: covered(one.text, page) })),
      ...connected,
      ...files.map(aboutFile),
    ];
  }

  function textOf(file: VaultFile): Promise<DocText> {
    let text = texts.get(file.id);
    if (!text) {
      const read = async () =>
        o.read(await openContent(v, file.id, o.signal), file.item.mimeType, { signal: o.signal });
      texts.set(file.id, (text = read()));
    }
    return text;
  }

  async function readFile(id: string, from: number, room: number): Promise<string> {
    const file = model.files.peek().get(id);
    if (!file) return 'There is no such file.';
    if (isSecret(v, file)) return `${HIDDEN} Deedbox does not show documents of this category.`;
    if (sizeOf(file) > MAX_BYTES) return 'This file is too large to read.';
    // Before the download: this also begins to unlock what has to be covered in the text.
    const head = fit([aboutFile(file)], room);
    let text: DocText;
    try {
      text = await textOf(file);
    } catch (error) {
      o.signal.throwIfAborted();
      console.warn(error);
      const isLocked = error instanceof DocumentError && error.problem === 'password';
      return isLocked ? 'This file needs a password.' : 'This file cannot be read now.';
    }
    const page = pageOf(file.pageId);
    const total = text.pages.length;
    const start = Math.min(Math.max(1, from), total);
    const read = seen.get(id) ?? new Set<number>();
    let left = room - head.length - 200;
    const shown: string[] = [];
    for (const { n, text: words } of text.pages.slice(start - 1)) {
      const body = harmless(covered(words, page)).trim();
      const isFirst = shown.length === 0;
      if (left <= 0 || (body.length > left && !isFirst)) break;
      const part = body.length > left ? `${body.slice(0, left)}\n${CUT}` : body;
      shown.push(`<page n="${n}">\n${part}\n</page>`);
      left -= part.length + 24;
      read.add(n);
    }
    seen.set(id, read);
    const last = start + shown.length - 1;
    if (shown.length === 0 || text.pages.every(({ text: words }) => !words.trim())) {
      return `${head}\nThere are no words in this file that Deedbox can read.`;
    }
    const rest = last < total ? `Read on from page ${last + 1}.` : null;
    const about = [`Pages ${start} to ${last} of ${total}.`, rest, text.truncated && CUT];
    return [head, '<document>', ...shown, '</document>', about.filter(Boolean).join(' ')].join(
      '\n',
    );
  }

  function listGaps(id: string): Line[] {
    const page = pageOf(id);
    if (id && !page) return [{ text: 'There is no such record.' }];
    const pages = page ? [page] : [...model.pages.peek().values()];
    const gaps = pages
      .filter(({ doc }) => page !== undefined || !doc.archived.v)
      .flatMap((one) => {
        const missing = missingDocuments(v, one).map(({ label }) => label);
        const about = aboutPage(one);
        return missing.length === 0
          ? []
          : [{ ...about, text: `${about.text} | missing: ${missing.join(', ')}` }];
      });
    return gaps.length > 0 ? gaps : [{ text: 'Nothing is missing.' }];
  }

  return {
    async run({ tool, argument, page }, room) {
      o.signal.throwIfAborted();
      const wanted = argument.trim();
      switch (tool) {
        case 'search':
          return fit(search(wanted), room);
        case 'get_page':
          return fit(getPage(wanted), room);
        case 'read_file':
          return readFile(wanted, page, room);
        case 'list_gaps':
          return fit(listGaps(wanted), room);
      }
    },
    cite(id, page) {
      if (!known.has(id)) return null;
      const file = model.files.peek().get(id);
      if (!file) return pageOf(id) ? { kind: 'page', id, page: null } : null;
      const isPaged = file.item.mimeType === 'application/pdf' && seen.get(id)?.has(page);
      return { kind: 'file', id, page: isPaged ? page : null };
    },
    knows: (id) => known.has(id),
  };
}
