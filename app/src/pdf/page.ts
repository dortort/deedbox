import type { Content, TDocumentDefinitions } from 'pdfmake/interfaces';

export const PAGE = { width: 595.28, height: 841.89 };
export const SIDE = 56;
export const CELL = { x: 6, y: 4 };
export const SMALL = 9;
export const MUTED = '#5f5648';
export const LINE = '#e3d9c6';

/** A document without any functions, because it goes to a worker. */
export interface Plan {
  definition: Omit<TDocumentDefinitions, 'footer'>;
  footer: {
    lines: Content[];
    /** With `{page}` and `{total}` where the numbers go. */
    pageOf: string;
  };
}
