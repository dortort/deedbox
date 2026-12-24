import type { AiProvider } from '../ai/types.ts';
import type { FieldValue, Sealed } from '../vault/formats.ts';
import type { OpenVault } from '../vault/open.ts';

export interface DocText {
  pages: { n: number; text: string; from: 'text' | 'ocr' }[];
  truncated: boolean;
}

export type ReadDocument = (
  file: Blob,
  mime: string,
  o: { signal: AbortSignal; onProgress?(done: number, total: number): void },
) => Promise<DocText>;

export interface Candidate<T> {
  id: T;
  score: number;
}

export interface Suggestion {
  tier: 'local' | 'model';
  docType: string | null;
  pageType: string | null;
  /** Best first. */
  types: Candidate<string>[];
  pageId: string | null;
  pages: Candidate<string>[];
  title: string | null;
  summary: string | null;
  keywords: string[];
  fields: {
    key: string;
    value: FieldValue | null;
    /** Seals { value, quote }, which are then both null. */
    e?: Sealed;
    sensitive?: true;
    from: 'validator' | 'model';
    page: number | null;
    quote: string | null;
    warning?: string;
  }[];
  reminders: { ruleId: string | null; title: string; due: string }[];
  connections: string[];
  institution: string | null;
}

export type SuggestLocal = (v: OpenVault, text: DocText, fileName: string) => Promise<Suggestion>;

export type SuggestWithModel = (
  ai: AiProvider,
  v: OpenVault,
  text: DocText,
  local: Suggestion,
  signal: AbortSignal,
) => Promise<Suggestion>;
