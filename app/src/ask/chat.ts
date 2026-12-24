import type { App } from '../app.ts';
import type { Json } from '../core/json.ts';
import { live } from '../sync/registers.ts';
import type { Register } from '../vault/formats.ts';
import type { Turn } from './types.ts';

/** `chat-<id>.json`, which only its writer can see. A map is missing until something is in it. */
export interface ChatDoc {
  schema: 1;
  kind: 'chat';
  vaultId?: Register<string>;
  title?: Register<string>;
  /** In the order of the keys. */
  turns?: Record<string, Register<Turn>>;
}

export interface KeptTurn extends Turn {
  key: string;
}

export interface Chat {
  id: string;
  title: string;
  turns: KeptTurn[];
  /** Of the last question. */
  askedAt: number;
}

const PREFIX = 'chat-';
const MAX_TITLE = 80;
const nameOf = (id: string) => `${PREFIX}${id}.json`;
const timeOf = (key: string) => Number.parseInt(key, 10);

export const allChats = (app: App) => app.private.docs<ChatDoc>(PREFIX);

/** The chats about one household, the latest first. It reads signals. */
export function chatsOf(app: App, vaultId: string): Chat[] {
  return [...allChats(app).value.value]
    .flatMap(([name, doc]): Chat[] => {
      if (doc.vaultId?.v !== vaultId) return [];
      const turns = Object.entries(live(doc.turns ?? {}))
        .flatMap(([key, { v }]) => (v ? [{ key, ...v }] : []))
        .toSorted((a, b) => (a.key < b.key ? -1 : 1));
      const askedAt = timeOf(turns.at(-1)?.key ?? '0');
      const id = name.slice(PREFIX.length, -'.json'.length);
      return [{ id, title: doc.title?.v ?? '', turns, askedAt }];
    })
    .toSorted((a, b) => b.askedAt - a.askedAt);
}

export function titleOf(question: string): string {
  const line = question.replaceAll(/\s+/g, ' ').trim();
  if (line.length <= MAX_TITLE) return line;
  const cut = line.slice(0, MAX_TITLE);
  return `${cut.slice(0, cut.lastIndexOf(' ') + 1 || MAX_TITLE).trim()}…`;
}

/**
 * Two devices can ask in the same chat at once, so a key is random too. It is later than all others
 * even where the clock of this device is behind.
 */
export async function addQuestion(
  app: App,
  vaultId: string,
  chat: Chat | null,
  question: Pick<Turn, 'text' | 'files'>,
): Promise<string> {
  const id = chat?.id ?? crypto.randomUUID();
  const time = Math.max(app.clock.now(), (chat?.askedAt ?? 0) + 1);
  const key = `${String(time).padStart(13, '0')}-${crypto.randomUUID().slice(0, 8)}.0`;
  const turn: Turn = { role: 'user', citations: [], checklist: null, ...question };
  await app.private.doc(nameOf(id)).edit((e) => {
    if (!chat) {
      e.set(['vaultId'], vaultId);
      e.set(['title'], titleOf(question.text));
    }
    e.set(['turns', key], turn as unknown as Json);
  });
  return id;
}

/** Next to its question, whatever another device has added after that. */
export function addAnswer(app: App, id: string, question: string, answer: Turn): Promise<void> {
  return changeTurn(app, id, question.replace(/0$/, '1'), answer);
}

export function changeTurn(app: App, id: string, key: string, turn: Turn): Promise<void> {
  const change = turn as unknown as Json;
  return app.private.doc(nameOf(id)).edit((e) => e.set(['turns', key], change));
}

export function renameChat(app: App, id: string, title: string): Promise<void> {
  return app.private.doc(nameOf(id)).edit((e) => e.set(['title'], title));
}

export function deleteChat(app: App, id: string): Promise<void> {
  return app.private.remove(nameOf(id));
}
