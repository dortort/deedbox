import { cardOf } from '../../vcard/card.ts';
import { writeCard } from '../../vcard/write.ts';
import type { Page } from '../../vault/model.ts';

const RELEASE_AFTER = 60_000;

export function vCardFile(page: Page): File {
  const name = `${page.title.replace(/[\\/:*?"<>|\p{Cc}]/gu, ' ').trim() || 'contact'}.vcf`;
  return new File([writeCard(cardOf(page))], name, { type: 'text/vcard;charset=utf-8' });
}

export function exportCard(page: Page): void {
  const file = vCardFile(page);
  const link = document.createElement('a');
  link.href = URL.createObjectURL(file);
  link.download = file.name;
  link.click();
  // Some browsers read it only after the click has returned.
  setTimeout(() => URL.revokeObjectURL(link.href), RELEASE_AFTER);
}
