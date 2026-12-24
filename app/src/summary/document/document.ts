import { categoryOf, registry } from '@deedbox/registry';
import { formatInstant } from '../../i18n/format.ts';
import { locale, registryLabel } from '../../i18n/messages.ts';
import type { PdfBlock, PdfDoc } from '../../pdf/doc.ts';
import { live } from '../../sync/registers.ts';
import type { Page, VaultFile } from '../../vault/model.ts';
import type { OpenVault } from '../../vault/open.ts';
import { inOrder } from '../../vault/order.ts';
import { isSummary } from '../state.ts';
import { appAddress } from './address.ts';
import {
  accessBlocks,
  checklistBlocks,
  contactBlocks,
  inboxBlocks,
  otherBlocks,
  peopleBlocks,
  reminderBlocks,
} from './lists.ts';
import { recordBlocks, run } from './record.ts';
import type { Household } from './record.ts';
import { t } from './strings.ts';
import type { Contents, Texts } from './texts.ts';

const newPage: PdfBlock = { kind: 'pageBreak' };
const heading = (text: string): PdfBlock => ({ kind: 'heading', level: 1, text });
const paragraph = (text: string): PdfBlock => ({ kind: 'paragraph', runs: run(text) });
const categoryName = (id: string) => registryLabel(categoryOf(id)?.label ?? '');
const isUnknown = ({ category }: Page) => categoryOf(category) === undefined;

function filesByPage(v: OpenVault, files: readonly VaultFile[]): Map<string, VaultFile[]> {
  const byId = new Map(files.map((file) => [file.id, file]));
  const found = new Map<string, VaultFile[]>();
  for (const page of v.model.pages.peek().values()) {
    const linked = Object.keys(live(page.doc.files)).flatMap((id) => byId.get(id) ?? []);
    found.set(page.id, linked);
  }
  for (const file of files) {
    const own = found.get(file.pageId ?? '');
    if (own && !own.includes(file)) own.push(file);
  }
  return found;
}

function myName({ app }: OpenVault): string {
  const session = app.auth.state.peek();
  return session.status === 'signed-out' ? '' : session.account.name || session.account.email;
}

function coverBlocks(h: Household, o: Contents & { name: string; files: number }): PdfBlock[] {
  const { v, texts } = h;
  const date = formatInstant(new Date(v.app.clock.now()).toISOString());
  const lost = v.model.unreadable.peek();
  const names = new Intl.ListFormat(locale.value).format(
    lost.map(({ name }) => `“${texts.ofPage(undefined).name(name)}”`),
  );
  const records = t('records', { n: v.model.pages.peek().size });
  return [
    { kind: 'heading', level: 1, text: t('title') },
    { kind: 'heading', level: 2, text: o.name },
    paragraph(
      [
        t('madeOn', { date, name: myName(v) }),
        t('holds', { records, documents: t('documents', { n: o.files }) }),
      ].join('\n'),
    ),
    {
      kind: 'paragraph',
      runs: [{ text: t(o.sensitive ? 'withSensitive' : 'withoutSensitive'), bold: true }],
    },
    ...(lost.length > 0 ? [paragraph(t('unreadable', { n: lost.length, names }))] : []),
    ...(texts.hasLocked() ? [paragraph(t('withLocked'))] : []),
    paragraph(t('howTo', { name: o.name })),
    { kind: 'qr', value: appAddress('/'), caption: t('openHousehold') },
  ];
}

/** Everything the household knows, put together at one moment. */
export function summaryDoc(v: OpenVault, texts: Texts, o: Contents): PdfDoc {
  const { files: allFiles, pages: allPages, vault } = v.model;
  const doc = vault.peek();
  const name = doc?.name.v ?? '';
  const files = [...allFiles.peek().values()].filter((file) => !isSummary(file));
  const h: Household = { v, texts, filesOf: filesByPage(v, files) };
  const sorted = inOrder(allPages.peek().values(), doc?.order);
  const present = sorted.filter(({ doc: { archived } }) => !archived.v);
  const archived = sorted.filter(({ doc: { archived: is } }) => is.v);
  const inbox = files.filter(({ status }) => status === 'inbox');
  const others = files.filter(
    ({ pageId, status }) => status === 'filed' && !allPages.peek().has(pageId ?? ''),
  );

  const inCategory = (id: string) => present.filter(({ category }) => category === id);
  const empty = registry.categories.filter(({ id }) => inCategory(id).length === 0);
  const names = new Intl.ListFormat(locale.value, { type: 'disjunction' }).format(
    empty.map(({ id }) => categoryName(id)),
  );
  const section = (title: string, blocks: PdfBlock[]) =>
    blocks.length > 0 ? [newPage, heading(title), ...blocks] : [];
  const records = (pages: readonly Page[]) => pages.flatMap((page) => recordBlocks(h, page));

  const body = [
    newPage,
    { kind: 'heading', level: 1, text: t('contents') } as const,
    { kind: 'contents' } as const,
    ...(names ? [paragraph(t('nothingUnder', { categories: names }))] : []),
    newPage,
    ...peopleBlocks(h, present),
    ...accessBlocks(h),
    ...registry.categories.flatMap((category) => {
      const pages = inCategory(category.id);
      const checklist = checklistBlocks(h, category, pages);
      return section(categoryName(category.id), [...checklist, ...records(pages)]);
    }),
    ...section(t('otherRecords'), records(present.filter(isUnknown))),
    newPage,
    ...contactBlocks(h, present),
    ...reminderBlocks(h, present),
    ...inboxBlocks(h, inbox),
    ...otherBlocks(h, others),
    ...section(
      t('archived'),
      archived.flatMap((page) => recordBlocks(h, page, categoryName(page.category))),
    ),
  ];
  // Last, because only then it is known whether anything is locked.
  const cover = coverBlocks(h, { ...o, name, files: files.length });
  return { title: t('title'), footer: t('footer', { name }), blocks: [...cover, ...body] };
}
