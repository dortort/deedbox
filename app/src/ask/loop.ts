import { readDocument } from '../pipeline/read.ts';
import type { ReadDocument } from '../pipeline/types.ts';
import { AiError, checkShape } from '../ai/types.ts';
import type { AiProvider } from '../ai/types.ts';
import type { OpenVault } from '../vault/open.ts';
import { ANSWER_SCHEMA, instructions, STEP_SCHEMA } from './prompt.ts';
import type { Reply, Step } from './prompt.ts';
import { createTools } from './tools.ts';
import type { Call, Tools } from './tools.ts';
import type { Checklist, Citation, Turn } from './types.ts';

export const MAX_STEPS = 8;
/** More than this at once is a model that has lost its way. */
export const MAX_CALLS = 5;
/** About twenty pages. Services bill for every character. */
const MAX_RESULT = 60_000;
/** With less room than this, another result would not tell anything. */
const MIN_ROOM = 800;

type Message = Parameters<AiProvider['generateStructured']>[0]['messages'][number];

const LAST =
  'This was the last step. Answer now from what you know, and say what you could not find.';
const NEITHER = 'You neither called a tool nor answered.';

const sizeOf = (messages: readonly Message[]) =>
  messages.reduce((sum, { content }) => sum + content.length, 0);

/** A file can be called anything, so its line is marked as data like all the others. */
async function withFiles(tools: Tools, turn: Pick<Turn, 'files' | 'text'>): Promise<string> {
  const about = await tools.about(turn.files);
  return about ? `${turn.text}\n<result tool="added_files">\n${about}\n</result>` : turn.text;
}

const reply = (turn: Turn): Reply => ({
  answer: turn.text,
  citations: turn.citations.map(({ id, page }) => ({ id, page: page ?? 0 })),
  checklists: turn.checklist ? [{ title: turn.checklist.title, items: turn.checklist.items }] : [],
  toFile: turn.files,
});

/** The latest questions with an answer, as many as fit. */
async function past(tools: Tools, turns: readonly Turn[], room: number): Promise<Message[]> {
  const messages: Message[] = [];
  let left = room;
  for (let i = turns.length - 1; i > 0; i -= 1) {
    const [asked, answered] = [turns[i - 1], turns[i]];
    if (asked?.role !== 'user' || answered?.role !== 'assistant') continue;
    const pair: Message[] = [
      { role: 'user', content: await withFiles(tools, asked) },
      { role: 'assistant', content: JSON.stringify(reply(answered)) },
    ];
    left -= sizeOf(pair);
    if (left < 0) break;
    messages.unshift(...pair);
  }
  return messages;
}

function citationsOf(tools: Tools, cited: Reply['citations']): Citation[] {
  const found = new Map<string, Citation>();
  for (const { id, page } of cited) {
    const citation = tools.cite(id, page);
    if (citation) found.set(`${id}/${citation.page ?? ''}`, citation);
  }
  return [...found.values()];
}

function checklistOf([first]: Reply['checklists']): Checklist | null {
  const title = first?.title.replaceAll(/\s+/g, ' ').trim() ?? '';
  const items = (first?.items ?? []).map((item) => item.replaceAll(/\s+/g, ' ').trim());
  const filled = items.filter(Boolean);
  return title && filled.length > 0 ? { title, items: filled } : null;
}

/** Only what waits in the Inbox, for somebody who can open it. */
function fileable(v: OpenVault, tools: Tools, ids: readonly string[]): string[] {
  if (v.role === 'partial') return [];
  const files = v.model.files.peek();
  return [...new Set(ids)].filter((id) => tools.knows(id) && files.get(id)?.status === 'inbox');
}

/**
 * Lets the model look things up until it answers. The tools only read, so whatever a document
 * talks the model into, the worst outcome is a wrong answer.
 */
export async function ask(
  ai: AiProvider,
  v: OpenVault,
  /** The last one is the question. */
  turns: readonly Turn[],
  o: { signal: AbortSignal; onCall?: (call: Call) => void; read?: ReadDocument },
): Promise<Turn> {
  const { onCall, read = readDocument, signal } = o;
  const question = turns.at(-1);
  if (!question) throw new RangeError('there is no question');
  const known = turns.flatMap(({ citations, files }) => [
    ...citations.map(({ id }) => id),
    ...files,
  ]);
  const tools = createTools(v, { read, signal, known });
  const system = instructions(v);
  const content = await withFiles(tools, question);
  const messages: Message[] = [
    ...(await past(tools, turns.slice(0, -1), ai.maxInputChars / 4)),
    { role: 'user', content },
  ];
  const roomLeft = () => ai.maxInputChars - system.length - sizeOf(messages);
  if (roomLeft() < 0) throw new AiError('too-long');

  async function next<T>(schema: typeof STEP_SCHEMA): Promise<T> {
    const answer = await ai.generateStructured({ system, messages: [...messages], schema, signal });
    signal.throwIfAborted();
    if (!checkShape(schema, answer)) throw new AiError('bad-output');
    return answer as T;
  }

  async function run(calls: readonly Call[]): Promise<string> {
    // Half of what is left, so that there is room for what the model wants to know after this.
    const share = Math.floor(roomLeft() / 2 / calls.length);
    const results = await Promise.all(
      calls.map(async (call) => {
        onCall?.(call);
        const result = await tools.run(call, Math.min(MAX_RESULT, share));
        return `<result tool="${call.tool}">\n${result}\n</result>`;
      }),
    );
    return results.join('\n');
  }

  function finish({ answer, checklists, citations, toFile }: Reply): Turn | null {
    const checklist = checklistOf(checklists);
    const text = answer?.trim() ?? '';
    if (!text && !checklist) return null;
    const files = fileable(v, tools, toFile);
    return { role: 'assistant', text, citations: citationsOf(tools, citations), files, checklist };
  }

  for (let step = 1; step < MAX_STEPS && roomLeft() > MIN_ROOM; step += 1) {
    const { calls, ...said } = await next<Step>(STEP_SCHEMA);
    const wanted = calls.slice(0, MAX_CALLS);
    const answer = wanted.length === 0 ? finish(said) : null;
    if (answer) return answer;
    const result = wanted.length === 0 ? NEITHER : await run(wanted);
    messages.push(
      { role: 'assistant', content: JSON.stringify({ calls: wanted, ...said }) },
      { role: 'user', content: result },
    );
  }
  const last = messages.pop();
  messages.push({ role: 'user', content: `${last?.content ?? ''}\n\n${LAST}` });
  const answer = finish(await next<Reply>(ANSWER_SCHEMA));
  if (!answer) throw new AiError('bad-output');
  return answer;
}
