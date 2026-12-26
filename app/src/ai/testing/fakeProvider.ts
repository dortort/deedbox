import type { Reading } from '../prompt.ts';
import { AiError, checkShape } from '../types.ts';
import type { AiProvider } from '../types.ts';

type Request = Parameters<AiProvider['generateStructured']>[0];

export type Reply = object | ((request: Request) => unknown);

export interface FakeProvider extends AiProvider {
  requests: Request[];
}

/** The last reply also answers all requests after it. */
export function fakeProvider(
  replies: readonly Reply[],
  o: Partial<Pick<AiProvider, 'id' | 'maxInputChars'>> = {},
): FakeProvider {
  const requests: Request[] = [];
  return {
    id: 'anthropic',
    maxInputChars: 600_000,
    ...o,
    requests,
    async generateStructured(request) {
      request.signal.throwIfAborted();
      requests.push(request);
      const reply = replies[Math.min(requests.length, replies.length) - 1];
      const answer: unknown = typeof reply === 'function' ? await reply(request) : reply;
      if (answer instanceof Error) throw answer;
      if (!checkShape(request.schema, answer)) throw new AiError('bad-output');
      return answer;
    },
  };
}

export const reading = (said: Partial<Reading>): Reading => ({
  typeId: null,
  documentTypeId: null,
  title: null,
  summary: null,
  keywords: [],
  fields: [],
  reminders: [],
  ...said,
});
