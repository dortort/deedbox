import { signal } from '@preact/signals';
import type { ReadonlySignal } from '@preact/signals';
import { activeProvider, AiError } from '../../ai/types.ts';
import type { AiErrorKind } from '../../ai/types.ts';
import { addAnswer, addQuestion, chatsOf, deleteChat } from '../../ask/chat.ts';
import type { Chat } from '../../ask/chat.ts';
import { ask } from '../../ask/loop.ts';
import type { Call } from '../../ask/tools.ts';
import type { OpenVault } from '../../vault/open.ts';

/** What this tab does about the last question of a chat. */
export type Run =
  { status: 'working'; calls: Call[] } | { status: 'failed'; why: AiErrorKind | 'unknown' };

const state = signal<ReadonlyMap<string, Run>>(new Map());
/** By chat. A run goes on while the person looks at another screen. */
export const runs: ReadonlySignal<ReadonlyMap<string, Run>> = state;

const working = new Map<string, { abort: AbortController; done: Promise<void> }>();

function show(id: string, next: Run | null): void {
  const all = new Map(state.peek());
  if (next) all.set(id, next);
  else all.delete(id);
  state.value = all;
}

const find = (v: OpenVault, id: string): Chat | null =>
  chatsOf(v.app, v.id).find((chat) => chat.id === id) ?? null;

async function run(v: OpenVault, id: string, stopped: AbortSignal): Promise<void> {
  const calls: Call[] = [];
  show(id, { status: 'working', calls });
  try {
    const ai = activeProvider.peek();
    const turns = find(v, id)?.turns ?? [];
    const question = turns.at(-1);
    if (!ai || question?.role !== 'user') return show(id, null);
    const onCall = (call: Call) => {
      calls.push(call);
      show(id, { status: 'working', calls: [...calls] });
    };
    const found = await ask(ai, v, turns, { signal: stopped, onCall });
    stopped.throwIfAborted();
    // Somebody may have deleted the chat on another device, and writing would bring it back.
    if (find(v, id)) await addAnswer(v.app, id, question.key, found);
    show(id, null);
  } catch (error) {
    if (stopped.aborted) return show(id, null);
    console.warn(error);
    show(id, { status: 'failed', why: error instanceof AiError ? error.kind : 'unknown' });
  }
}

/** Answers the last question of a chat. */
export function answer(v: OpenVault, id: string): Promise<void> {
  const now = working.get(id);
  if (now) return now.done;
  const abort = new AbortController();
  const done = run(v, id, abort.signal).finally(() => working.delete(id));
  working.set(id, { abort, done });
  return done;
}

/** Resolves with the ID of the chat as soon as the question is kept. The answer comes later. */
export async function askIn(
  v: OpenVault,
  chat: Chat | null,
  question: { text: string; files: string[] },
): Promise<string> {
  const id = await addQuestion(v.app, v.id, chat, question);
  void answer(v, id);
  return id;
}

export async function stop(id: string): Promise<void> {
  const now = working.get(id);
  now?.abort.abort();
  await now?.done;
}

/** An answer on its way would write the chat again, so it is stopped first. */
export async function removeChat(v: OpenVault, id: string): Promise<void> {
  await stop(id);
  await deleteChat(v.app, id);
}

export function stopAll(): void {
  for (const { abort } of working.values()) abort.abort();
  state.value = new Map();
}
