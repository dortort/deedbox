export interface PdfDoc {
  title: string;
  /** Stands at the bottom of every page, beside its number. */
  footer?: string;
  blocks: PdfBlock[];
}

/** A line feed in the text starts a new line. */
export interface PdfRun {
  text: string;
  bold?: true;
  italic?: true;
  link?: string;
}

export type PdfBlock =
  | { kind: 'heading'; level: 1 | 2 | 3; text: string }
  /** Lists the headings below it with their page numbers. */
  | { kind: 'contents' }
  | { kind: 'paragraph'; runs: PdfRun[] }
  | { kind: 'list'; ordered: boolean; start?: number; items: PdfRun[][] }
  | { kind: 'table'; header: string[]; rows: PdfRun[][][] }
  | { kind: 'qr'; value: string; caption: string }
  /** A page of its own, in the proportions of the image and as large as fits on A4. */
  | { kind: 'image'; jpeg: Blob; width: number; height: number; fullPage: true }
  | { kind: 'pageBreak' };
