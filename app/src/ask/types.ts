export interface Citation {
  kind: 'page' | 'file';
  id: string;
  /** Of a PDF with more than one page, from 1. */
  page: number | null;
}

export interface Checklist {
  title: string;
  items: string[];
  /** The record it was saved as. */
  pageId?: string;
}

/** A question or an answer, as `chat-<id>.json` keeps it. */
export interface Turn {
  role: 'user' | 'assistant';
  text: string;
  citations: Citation[];
  /** With a question, the files somebody added to it. With an answer, those it proposes to file. */
  files: string[];
  checklist: Checklist | null;
}
