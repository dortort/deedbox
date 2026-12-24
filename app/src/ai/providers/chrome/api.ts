import type { JsonSchema } from '../../types.ts';

interface Format {
  type: 'text';
  languages: string[];
}

interface Prompt {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

interface SessionOptions {
  expectedInputs: Format[];
  expectedOutputs: Format[];
  initialPrompts?: Prompt[];
  monitor?(target: EventTarget): void;
  signal?: AbortSignal;
}

/** The part of Chrome's Prompt API that Deedbox uses. TypeScript does not know it yet. */
export interface PromptApi {
  availability(
    o: SessionOptions,
  ): Promise<'unavailable' | 'downloadable' | 'downloading' | 'available'>;
  create(o: SessionOptions): Promise<PromptSession>;
}

export interface PromptSession {
  /** In tokens. */
  contextWindow: number;
  prompt(
    input: string,
    o: { responseConstraint: JsonSchema; signal: AbortSignal },
  ): Promise<string>;
  destroy(): void;
}
