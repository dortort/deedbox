import { formatInstant } from '../../i18n/format.ts';
import type { PdfBlock, PdfDoc } from '../../pdf/doc.ts';
import { t } from './strings.ts';

export interface Sheet {
  household: string;
  code: string;
  /** The address of the app. */
  app: string;
  madeAt: string;
}

const heading = (level: 1 | 2, text: string): PdfBlock => ({ kind: 'heading', level, text });
const paragraph = (text: string): PdfBlock => ({ kind: 'paragraph', runs: [{ text }] });

/** One page, to be read by somebody who may never have seen Deedbox. */
export function sheetDoc({ app, code, household, madeAt }: Sheet): PdfDoc {
  const address = app.replace(/^https:\/\//, '').replace(/[#/]+$/, '');
  const steps = [t('paperStepOpen', { address }), t('paperStepUnlock'), t('paperStepCode')];
  return {
    title: t('paperTitle'),
    footer: household,
    blocks: [
      heading(1, t('paperTitle')),
      paragraph(t('paperBody', { household })),
      paragraph(t('paperKeep')),
      heading(2, t('paperCode')),
      // In lines of three, so that nobody loses the place while typing.
      {
        kind: 'table',
        header: ['', '', ''],
        rows: [0, 3, 6].map((from) =>
          code
            .split('-')
            .slice(from, from + 3)
            .map((group, i) => [{ text: `${from + i + 1}.  ` }, { text: group, bold: true }]),
        ),
      },
      { kind: 'qr', value: code, caption: t('paperQr') },
      heading(2, t('paperUse')),
      { kind: 'list', ordered: true, items: steps.map((text) => [{ text }]) },
      paragraph(t('paperMade', { date: formatInstant(madeAt) })),
    ],
  };
}
