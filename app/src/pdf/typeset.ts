import pdfMake from 'pdfmake';
import type { CustomTableLayout } from 'pdfmake/interfaces';
import type { Fonts } from './fonts.ts';
import { CELL, LINE, MUTED, SIDE, SMALL } from './page.ts';
import type { Plan } from './page.ts';

export interface TypesetRequest {
  plan: Plan;
  fonts: Fonts;
}

export type TypesetAnswer =
  { progress: number } | { pdf: Uint8Array<ArrayBuffer> } | { failed: string };

const layouts: Record<string, CustomTableLayout> = {
  ruled: {
    hLineWidth: (i) => (i === 0 ? 0 : 0.5),
    vLineWidth: () => 0,
    hLineColor: () => LINE,
    paddingLeft: () => CELL.x,
    paddingRight: () => CELL.x,
    paddingTop: () => CELL.y,
    paddingBottom: () => CELL.y,
  },
  bare: { defaultBorder: false, paddingLeft: () => 0, paddingRight: () => 0 },
};

/** Takes about a second for a hundred pages and never pauses, so a page of the app must not call it. */
export async function typeset(
  { plan: { definition, footer }, fonts }: TypesetRequest,
  onProgress: (fraction: number) => void,
): Promise<Uint8Array<ArrayBuffer>> {
  // Nothing in a document is an address of something to load.
  pdfMake.setUrlAccessPolicy(() => false);
  pdfMake.setFonts({ Roboto: fonts });
  pdfMake.setTableLayouts(layouts);
  let shown = 0;
  pdfMake.setProgressCallback((fraction) => {
    if (fraction < shown + 0.01) return;
    shown = fraction;
    onProgress(fraction);
  });
  const document = pdfMake.createPdf({
    ...definition,
    footer: (current, total) => ({
      columns: [
        // A copy, because pdfmake writes the place of a node into it.
        { width: '*', stack: footer.lines.map((line) => structuredClone(line)) },
        {
          width: 100,
          text: footer.pageOf.replace('{page}', `${current}`).replace('{total}', `${total}`),
          fontSize: SMALL,
          color: MUTED,
          alignment: 'right',
        },
      ],
      margin: [SIDE, 20, SIDE, 0],
    }),
  });
  return (await document.getBuffer()) as Uint8Array<ArrayBuffer>;
}
