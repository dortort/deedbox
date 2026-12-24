import { today } from '../../core/dates.ts';
import { autoReminders } from '../../reminders/auto.ts';
import { readField } from '../../vault/fieldLock.ts';
import { missingDocuments } from '../../vault/missing.ts';
import type { Page } from '../../vault/model.ts';
import type { OpenVault } from '../../vault/open.ts';
import { t } from './strings.ts';

function nextDate(page: Page, from: string): string | null {
  if (!page.type) return null;
  const fields = Object.fromEntries(
    page.type.fields.map(({ key }) => {
      const read = readField(page, key);
      return [key, read.state === 'value' ? read.v : null];
    }),
  );
  const dates = autoReminders(page.type, fields).map(({ due }) => due);
  return dates.filter((due) => due >= from).toSorted()[0] ?? null;
}

/** Questions that this household has an answer to. None while it is empty. */
export function suggestions(v: OpenVault): string[] {
  const now = today(v.app.clock.now());
  const pages = [...v.model.pages.value.values()].filter(({ doc }) => !doc.archived.v);
  const [next] = pages
    .flatMap((page) => {
      const due = nextDate(page, now);
      return due === null ? [] : [{ page, due }];
    })
    .toSorted((a, b) => (a.due < b.due ? -1 : 1));
  const [lacking] = pages
    .map((page) => ({ page, n: missingDocuments(v, page).length }))
    .filter(({ n }) => n > 0)
    .toSorted((a, b) => b.n - a.n);
  const policy = pages.find(({ category }) => category === 'insurance');
  const file = [...v.model.files.value.values()].find(
    ({ item, pageId }) =>
      item.mimeType === 'application/pdf' &&
      v.model.pages.value.get(pageId ?? '')?.category !== 'passwords',
  );
  return [
    ...(next ? [t('askNext', { title: next.page.title })] : []),
    ...(lacking ? [t('askMissing', { title: lacking.page.title })] : []),
    ...(policy ? [t('askCover', { title: policy.title })] : []),
    ...(file ? [t('askFile', { name: file.item.name })] : []),
    ...(lacking ? [t('askChecklist')] : []),
  ].slice(0, 4);
}
