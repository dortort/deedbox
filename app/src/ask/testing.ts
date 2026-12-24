import type { Reply, Step } from './prompt.ts';
import type { Call, Tool } from './tools.ts';
import type { Turn } from './types.ts';

export const call = (tool: Tool, argument = '', page = 0): Call => ({ tool, argument, page });

/** A step in which only what matters to a test is said. */
export const step = (...calls: Call[]): Step => ({
  calls,
  answer: null,
  citations: [],
  checklists: [],
  toFile: [],
});

/** What a model answers when it calls nothing more. */
export const answer = (text: string, said: Partial<Reply> = {}): Step => ({
  ...step(),
  answer: text,
  ...said,
});

/** The same for the last step, whose schema has no calls. */
export function lastAnswer(text: string): Reply {
  const { answer: said, citations, checklists, toFile } = answer(text);
  return { answer: said, citations, checklists, toFile };
}

export const question = (text: string, files: string[] = []): Turn => ({
  role: 'user',
  text,
  citations: [],
  files,
  checklist: null,
});
