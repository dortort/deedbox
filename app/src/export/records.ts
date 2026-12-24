import { categoryOf, docType, registry } from '@deedbox/registry';
import type { FieldDef } from '@deedbox/registry';
import { fieldsOf } from '../forms/values.ts';
import { registryLabel } from '../i18n/messages.ts';
import { live } from '../sync/registers.ts';
import type { Texts } from '../summary/document/texts.ts';
import { cardOf } from '../vcard/card.ts';
import { writeCard } from '../vcard/write.ts';
import { readAccountNumber, readField } from '../vault/fieldLock.ts';
import type { FieldRead } from '../vault/fieldLock.ts';
import type { FieldValue } from '../vault/formats.ts';
import type { Page, VaultFile } from '../vault/model.ts';
import { connectionsOf } from '../vault/ops/connections.ts';
import { defaultEntry } from '../vault/ops/record.ts';
import type { OpenVault } from '../vault/open.ts';
import { inOrder } from '../vault/order.ts';
import type { Plan } from './plan.ts';

/** A value, or why it is not there. */
type Exported<T> =
  | { value: T; sensitive?: true }
  | { value: null; sensitive: true; withheld: 'locked' | 'left out' };

interface ExportedDocument {
  name: string;
  /** Null when it is not in the ZIP. */
  path: string | null;
  type: string | null;
  summary: string | null;
  keywords: string[];
  addedAt: string;
}

/** What `Records.json` holds. Its names are part of the format, so they stay as they are. */
export interface ExportedHousehold {
  format: 'deedbox-export';
  version: 1;
  exportedAt: string;
  household: string;
  records: object[];
  inbox: ExportedDocument[];
  /** Documents whose record this person cannot see. */
  otherDocuments: ExportedDocument[];
}

export interface Exporting {
  v: OpenVault;
  texts: Texts;
  plan: Plan;
  sensitive: boolean;
}

function secret<T>(read: FieldRead<T>, sensitive: boolean): Exported<T> | null {
  if (read.state === 'empty') return null;
  if (!sensitive) return { value: null, sensitive: true, withheld: 'left out' };
  if (read.state === 'locked') return { value: null, sensitive: true, withheld: 'locked' };
  return { value: read.v, sensitive: true };
}

/** The same value with each of its texts changed. */
function mapTexts<T>(value: T, change: (text: string) => string): T;
function mapTexts(value: unknown, change: (text: string) => string): unknown {
  if (typeof value === 'string') return change(value);
  if (Array.isArray(value)) return value.map((one) => mapTexts(one, change));
  if (typeof value !== 'object' || value === null) return value;
  return Object.fromEntries(
    Object.entries(value).map(([key, one]) => [key, mapTexts(one, change)]),
  );
}

function fieldOf(o: Exporting, page: Page, def: FieldDef): Exported<unknown> | null {
  const read: FieldRead<FieldValue> = readField(page, def.key);
  if (def.sensitive) return secret(read, o.sensitive);
  if (read.state !== 'value') return null;
  return { value: mapTexts(read.v, (text) => o.texts.part(page, def, text)) };
}

function documentOf({ plan, texts }: Exporting, file: VaultFile): ExportedDocument {
  const { docType: type, summary, keywords, addedAt } = file.entry ?? defaultEntry(file);
  const words = texts.ofFile(file);
  const label = docType(type ?? '')?.label;
  return {
    name: words.name(file.item.name),
    path: plan.pathOf.get(file.id) ?? null,
    type: label === undefined ? null : registryLabel(label),
    summary: summary === null ? null : words.prose(summary),
    keywords: keywords.map(words.name),
    addedAt,
  };
}

function recordOf(o: Exporting, page: Page, documents: ExportedDocument[]): object {
  const { doc, category, id, modifiedAt, title, type } = page;
  const pages = o.v.model.pages.peek();
  const words = o.texts.ofPage(page);
  const { declared, other } = fieldsOf(type, doc);
  const home = categoryOf(category);
  return {
    id,
    title: words.name(title),
    category: home ? registryLabel(home.label) : null,
    type: { id: doc.type.v, label: type ? registryLabel(type.label) : null },
    archived: doc.archived.v === true,
    createdAt: doc.createdAt,
    modifiedAt,
    fields: [...declared, ...other].flatMap((def) => {
      const field = fieldOf(o, page, def);
      return field ? [{ key: def.key, label: registryLabel(def.label), ...field }] : [];
    }),
    notes: words.prose(doc.notes.v ?? ''),
    accounts: Object.entries(live(doc.accounts)).flatMap(([accountId, { v: account }]) => {
      if (!account) return [];
      return [
        {
          name: words.name(account.name),
          service: words.name(account.serviceType),
          number: secret(readAccountNumber(page, accountId), o.sensitive),
          notes: words.prose(account.notes),
        },
      ];
    }),
    connections: [...connectionsOf(pages, id)].flatMap(([otherId, connection]) => {
      if (!connection) return [];
      const found = pages.get(otherId);
      const label = connection.label === undefined ? null : words.name(connection.label);
      return [
        { id: otherId, title: found ? o.texts.ofPage(found).name(found.title) : null, label },
      ];
    }),
    reminders: Object.entries(live(doc.reminders)).flatMap(([key, { v: reminder }]) => {
      if (!reminder) return [];
      const state = doc.reminderState[key]?.v;
      return [
        {
          title: words.name(reminder.title),
          due: reminder.due,
          notify: reminder.notify,
          repeat: reminder.repeat,
          notes: words.prose(reminder.notes),
          doneThrough: state?.doneThrough ?? null,
          muted: state?.muted ?? false,
        },
      ];
    }),
    documents,
  };
}

const rank = new Map(registry.categories.map(({ id }, i) => [id, i]));
const place = ({ category }: Page) => rank.get(category) ?? rank.size;

/** Also what is filed in another record and shown in this one too. */
const isIn = ({ id, pageId }: VaultFile, page: Page) =>
  pageId === page.id || live(page.doc.files)[id]?.v?.linkedFrom !== undefined;

/** All records with every detail, and the documents that belong to each. */
export function recordsOf(o: Exporting, household: string): ExportedHousehold {
  const { files, pages, vault } = o.v.model;
  const all = [...o.plan.pathOf.keys()].flatMap((id) => files.peek().get(id) ?? []);
  return {
    format: 'deedbox-export',
    version: 1,
    exportedAt: new Date(o.v.app.clock.now()).toISOString(),
    household,
    records: inOrder(pages.peek().values(), vault.peek()?.order)
      .toSorted((a, b) => place(a) - place(b))
      .map((page) => {
        const own = all.filter((file) => isIn(file, page));
        return recordOf(
          o,
          page,
          own.map((file) => documentOf(o, file)),
        );
      }),
    inbox: all.filter(({ status }) => status === 'inbox').map((file) => documentOf(o, file)),
    otherDocuments: all
      .filter(({ pageId, status }) => status === 'filed' && !pages.peek().has(pageId ?? ''))
      .map((file) => documentOf(o, file)),
  };
}

/** The records under Contacts, for an address book. Null when there are none. */
export function contactsOf({ texts, v }: Exporting): string | null {
  const contacts = [...v.model.pages.peek().values()].filter(
    ({ category }) => category === 'contacts',
  );
  if (contacts.length === 0) return null;
  return inOrder(contacts, v.model.vault.peek()?.order)
    .map((page) => {
      const { contact, name, prose } = texts.ofPage(page);
      const card = cardOf(page);
      return writeCard({
        ...card,
        name: name(page.title),
        aliases: card.aliases.map(name),
        company: name(card.company),
        jobTitle: name(card.jobTitle),
        notes: prose(card.notes),
        phones: card.phones.map(contact),
        emails: card.emails.map(contact),
        websites: card.websites.map(name),
        addresses: card.addresses.map((address) => mapTexts(address, contact)),
      });
    })
    .join('');
}
