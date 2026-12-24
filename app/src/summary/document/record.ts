import { docType } from '@deedbox/registry';
import { fieldsOf } from '../../forms/values.ts';
import { registryLabel } from '../../i18n/messages.ts';
import type { PdfBlock, PdfRun } from '../../pdf/doc.ts';
import { live } from '../../sync/registers.ts';
import type { Page, VaultFile } from '../../vault/model.ts';
import type { OpenVault } from '../../vault/open.ts';
import { connectionsOf } from '../../vault/ops/connections.ts';
import { defaultEntry } from '../../vault/ops/record.ts';
import { appAddress } from './address.ts';
import { t } from './strings.ts';
import type { Texts } from './texts.ts';

export interface Household {
  v: OpenVault;
  texts: Texts;
  /** The files of each record, those that are kept elsewhere and shown there too included. */
  filesOf: ReadonlyMap<string, readonly VaultFile[]>;
}

export const run = (text: string): PdfRun[] => (text ? [{ text }] : []);

export function titleOf({ texts }: Household, page: Page): string {
  return texts.ofPage(page).name(page.title) || t('unnamed');
}

export function linkTo(h: Household, page: Page): PdfRun[] {
  return [{ text: titleOf(h, page), link: appAddress(`/p/${page.id}`) }];
}

export function fileCells({ texts }: Household, file: VaultFile): PdfRun[][] {
  const { item } = file;
  const entry = file.entry ?? defaultEntry(file);
  const words = texts.ofFile(file);
  const name = { text: words.name(item.name), ...(item.webViewLink && { link: item.webViewLink }) };
  const type = docType(entry.docType ?? '')?.label;
  return [[name], run(type ? registryLabel(type) : ''), run(words.prose(entry.summary ?? ''))];
}

const byName = (a: { name: string }, b: { name: string }) => a.name.localeCompare(b.name);

function accountsOf({ texts }: Household, page: Page): PdfBlock[] {
  const words = texts.ofPage(page);
  const accounts = Object.entries(live(page.doc.accounts))
    .flatMap(([id, { v }]) => (v ? [{ id, ...v }] : []))
    .toSorted(byName);
  if (accounts.length === 0) return [];
  return [
    {
      kind: 'table',
      header: [t('account'), t('service'), t('number'), t('notes')],
      rows: accounts.map(({ id, name, notes, serviceType }) => [
        run(words.name(name)),
        run(words.name(serviceType)),
        texts.accountNumber(page, id),
        run(words.prose(notes)),
      ]),
    },
  ];
}

function connectionsLine(h: Household, page: Page): PdfBlock[] {
  const pages = h.v.model.pages.peek();
  const found = [...connectionsOf(pages, page.id)].flatMap(([id, connection]) => {
    if (!connection) return [];
    const other = pages.get(id);
    const label = connection.label ? h.texts.ofPage(page).name(connection.label) : '';
    return [{ name: other ? titleOf(h, other) : t('hidden'), label, other }];
  });
  if (found.length === 0) return [];
  const runs = found
    .toSorted(byName)
    .flatMap(({ label, name, other }): PdfRun[] => [
      { text: '\n' },
      { text: name, ...(other && { link: appAddress(`/p/${other.id}`) }) },
      ...run(label && ` (${label})`),
    ]);
  return [{ kind: 'paragraph', runs: [{ text: t('connected'), bold: true }, ...runs] }];
}

/** All that the household knows about one record. */
export function recordBlocks(h: Household, page: Page, about = ''): PdfBlock[] {
  const { texts, filesOf } = h;
  const { declared, other } = fieldsOf(page.type, page.doc);
  const details = [...declared, ...other].flatMap((def) => {
    const value = texts.field(page, def);
    return value.length > 0
      ? [[[{ text: registryLabel(def.label), bold: true as const }], value]]
      : [];
  });
  const notes = texts.ofPage(page).prose(page.doc.notes.v ?? '');
  const files = filesOf.get(page.id) ?? [];
  const type = page.type ? registryLabel(page.type.label) : '';
  const address = appAddress(`/p/${page.id}`);
  const kind = [type, about].filter(Boolean).map((text) => `${text} · `);
  return [
    { kind: 'heading', level: 2, text: titleOf(h, page) },
    { kind: 'paragraph', runs: [...run(kind.join('')), { text: t('open'), link: address }] },
    ...(details.length > 0 ? [{ kind: 'table' as const, header: [], rows: details }] : []),
    ...accountsOf(h, page),
    ...(notes
      ? [
          {
            kind: 'paragraph' as const,
            runs: [{ text: `${t('notes')}\n`, bold: true as const }, ...run(notes)],
          },
        ]
      : []),
    ...connectionsLine(h, page),
    ...(files.length > 0
      ? [
          {
            kind: 'table' as const,
            header: [t('document'), t('documentType'), t('about')],
            rows: files.map((file) => fileCells(h, file)),
          },
        ]
      : []),
    {
      kind: 'qr',
      value: address,
      caption: t('openRecord', { title: titleOf(h, page) }),
    },
  ];
}
