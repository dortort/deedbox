import { docType, registry } from '@deedbox/registry';
import type { Category } from '@deedbox/registry';
import { today } from '../../core/dates.ts';
import { fieldLabel } from '../../forms/values.ts';
import { formatDate, formatInstant } from '../../i18n/format.ts';
import { registryLabel } from '../../i18n/messages.ts';
import type { PdfBlock, PdfRun } from '../../pdf/doc.ts';
import { openReminders } from '../../reminders/open.ts';
import { live } from '../../sync/registers.ts';
import type { AccessDoc, Member, ScopeItem } from '../../vault/formats.ts';
import { missingDocuments } from '../../vault/missing.ts';
import type { Page, VaultFile } from '../../vault/model.ts';
import { fileCells, linkTo, run, titleOf } from './record.ts';
import type { Household } from './record.ts';
import { t } from './strings.ts';

const heading = (text: string): PdfBlock => ({ kind: 'heading', level: 1, text });
const paragraph = (text: string): PdfBlock => ({ kind: 'paragraph', runs: run(text) });
const docTypes = (ids: readonly string[]) =>
  ids.map((id) => registryLabel(docType(id)?.label ?? id)).join('\n');

/** Records with some of their fields, one line each. */
function directory(h: Household, pages: readonly Page[], keys: readonly string[]): PdfBlock {
  return {
    kind: 'table',
    header: [t('name'), ...keys.map((key) => fieldLabel(key, pages[0]?.type))],
    rows: pages.map((page) => [
      linkTo(h, page),
      ...keys.map((key) => {
        const def = page.type?.fields.find((field) => field.key === key);
        return def ? h.texts.field(page, def) : [];
      }),
    ]),
  };
}

export function peopleBlocks(h: Household, pages: readonly Page[]): PdfBlock[] {
  const people = pages.filter(({ type }) => type?.id === 'family.person');
  if (people.length === 0) return [];
  return [
    heading(t('people')),
    directory(h, people, ['relationship', 'birthDate', 'phone', 'email']),
  ];
}

export function contactBlocks(h: Household, pages: readonly Page[]): PdfBlock[] {
  const contacts = pages.filter(({ category }) => category === 'contacts');
  if (contacts.length === 0) return [];
  return [heading(t('contacts')), directory(h, contacts, ['phone', 'email', 'address'])];
}

function scopeName(h: Household, { kind, id }: ScopeItem): string {
  const { files, pages } = h.v.model;
  if (kind === 'category') {
    return registryLabel(registry.categories.find((category) => category.id === id)?.label ?? id);
  }
  if (kind === 'page') {
    const page = pages.peek().get(id);
    return page ? titleOf(h, page) : t('hidden');
  }
  const file = files.peek().get(id);
  return file ? h.texts.ofFile(file).name(file.item.name) : t('hidden');
}

const isWaiting = ({ role }: Member) => role === 'legacy';

function seen(h: Household, member: Member): string {
  const { role, scope } = member;
  if (isWaiting(member)) return t('noAccessYet');
  if (role !== 'partial') return t('everything');
  return scope
    .map((item) => t(item.access === 'edit' ? 'mayEdit' : 'mayView', { name: scopeName(h, item) }))
    .join('\n');
}

function untilOf(member: Member): string {
  if (isWaiting(member)) return '';
  return member.expiresAt ? formatInstant(member.expiresAt) : t('noEnd');
}

export function accessBlocks(h: Household): PdfBlock[] {
  const roster = h.v.model.system<AccessDoc>('access').peek();
  const members = Object.values(live(roster?.members ?? {})).flatMap(({ v }) => v ?? []);
  if (members.length === 0) return [];
  return [
    heading(t('access')),
    paragraph(t('accessHelp')),
    ...(members.some(isWaiting) ? [paragraph(t('legacyHelp'))] : []),
    {
      kind: 'table',
      header: [t('name'), t('role'), t('sees'), t('until')],
      rows: members.map((member) => [
        run([...new Set([member.name, member.email])].filter(Boolean).join('\n')),
        run(t(member.role)),
        run(seen(h, member)),
        run(untilOf(member)),
      ]),
    },
  ];
}

/** Which of the documents that people usually keep are there, for each record that has any. */
export function checklistBlocks(
  h: Household,
  category: Category,
  pages: readonly Page[],
): PdfBlock[] {
  const rows = pages.flatMap((page): PdfRun[][][] => {
    const expected = page.type?.expects ?? [];
    if (expected.length === 0) return [];
    const missing = missingDocuments(h.v, page).map(({ id }) => id);
    const here = expected.filter((id) => !missing.includes(id));
    return [[linkTo(h, page), run(docTypes(here)), run(docTypes(missing) || t('complete'))]];
  });
  if (rows.length === 0) return [];
  const title = t('checklist', { category: registryLabel(category.label) });
  return [
    { kind: 'heading', level: 2, text: title },
    { kind: 'table', header: [t('record'), t('here'), t('missing')], rows },
  ];
}

/** What is still to come, and what is overdue, by date. */
export function reminderBlocks(h: Household, pages: readonly Page[]): PdfBlock[] {
  const now = today(h.v.app.clock.now());
  const open = pages.flatMap((page) =>
    openReminders(page).map(({ next, reminder }) => ({ ...reminder, next, page })),
  );
  if (open.length === 0) return [];
  return [
    heading(t('reminders')),
    {
      kind: 'table',
      header: [t('due'), t('reminder'), t('record'), t('repeats')],
      rows: open
        .toSorted((a, b) => a.next.localeCompare(b.next))
        .map(({ next, notes, page, repeat, title }) => [
          [
            { text: formatDate(next) },
            ...(next < now ? [{ text: `\n${t('overdue')}`, bold: true as const }] : []),
          ],
          run(
            [h.texts.ofPage(page).name(title), h.texts.ofPage(page).prose(notes)]
              .filter(Boolean)
              .join('\n'),
          ),
          linkTo(h, page),
          run(t(repeat)),
        ]),
    },
  ];
}

export function inboxBlocks(h: Household, files: readonly VaultFile[]): PdfBlock[] {
  if (files.length === 0) return [];
  const cells = (file: VaultFile) => [
    fileCells(h, file)[0] ?? [],
    run(formatInstant(file.item.createdTime)),
  ];
  return [
    heading(t('inbox')),
    paragraph(t('inboxHelp')),
    { kind: 'table', header: [t('document'), t('added')], rows: files.map(cells) },
  ];
}

export function otherBlocks(h: Household, files: readonly VaultFile[]): PdfBlock[] {
  if (files.length === 0) return [];
  const header = [t('document'), t('documentType'), t('about')];
  return [
    heading(t('otherDocuments')),
    { kind: 'table', header, rows: files.map((file) => fileCells(h, file)) },
  ];
}
