import { safeFileName } from '../../core/fileName.ts';
import { saveBlob } from '../../preview/download.ts';
import { cardOf } from '../../vcard/card.ts';
import { writeCard } from '../../vcard/write.ts';
import type { Page } from '../../vault/model.ts';
import { t } from './strings.ts';

export function vCardFile(page: Page): File {
  const name = `${safeFileName(page.title, t('cardName'))}.vcf`;
  return new File([writeCard(cardOf(page))], name, { type: 'text/vcard;charset=utf-8' });
}

export function exportCard(page: Page): void {
  const file = vCardFile(page);
  saveBlob(file, file.name);
}
