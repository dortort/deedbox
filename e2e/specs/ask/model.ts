import type { AiRequest } from '../../support/aiHosts.ts';

export interface Call {
  tool: 'search' | 'get_page' | 'read_file' | 'list_gaps';
  argument: string;
  page: number;
}

const NOTHING = { answer: null, citations: [], checklists: [], toFile: [] };

export const calls = (...list: Call[]) => ({ ...NOTHING, calls: list });
export const says = (answer: string, more: object = {}) => ({
  ...NOTHING,
  calls: [],
  answer,
  ...more,
});

/** The text of the messages, the latest last. */
export const messagesOf = ({ body }: AiRequest): string[] =>
  (body.messages as { content: unknown }[]).map(({ content }) =>
    typeof content === 'string' ? content : JSON.stringify(content),
  );

/** Reads the ID of a file or record from what the tools have told. */
export const idOf = (kind: 'file' | 'record', name: string, texts: readonly string[]): string =>
  new RegExp(`${kind} (\\S+) \\| ${name}`).exec(texts.join('\n'))?.[1] ?? '';
