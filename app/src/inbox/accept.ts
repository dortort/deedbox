import { LockedFields } from '../core/errors.ts';
import type { Json } from '../core/json.ts';
import { GoogleError } from '../google/http.ts';
import type { Suggestion } from '../pipeline/types.ts';
import { isPassing } from '../sync/converge.ts';
import { live } from '../sync/registers.ts';
import { NUMBER } from '../suggest/accounts.ts';
import { newCompany } from '../suggest/institutions.ts';
import { fieldLock } from '../vault/fieldLock.ts';
import type { AcceptPlan, FieldValue, Register, Reminder } from '../vault/formats.ts';
import type { Page } from '../vault/model.ts';
import type { OpenVault } from '../vault/open.ts';
import {
  accountsOf,
  billsFolderOf,
  filesIn,
  removeAccount,
  seesBillsOf,
} from '../vault/ops/accounts.ts';
import { connect } from '../vault/ops/connections.ts';
import { likelyLabel } from '../vault/ops/connectionsMatch.ts';
import type { FileDest } from '../vault/ops/files.ts';
import { moveFile, renameFile, setFileType } from '../vault/ops/files.ts';
import { createPage, editPage } from '../vault/ops/pages.ts';
import { noAccess } from '../vault/ops/record.ts';
import { billsFolderFor } from './account.ts';
import {
  cleanUp,
  dropExtractions,
  editExtraction,
  extractionOf,
  extractionsOf,
  refreshExtractions,
} from './extraction.ts';
import { buildPlan, derivedId, openField, replacedBy, sameRecord } from './plan.ts';
import type { Decision, Field } from './plan.ts';

/**
 * Files a document as somebody decided. The decision is stored before anything else happens, so
 * another device can finish it. Of two decisions about one file only one is carried out. Resolves
 * with the ID of the record the file is in, or null when somebody has deleted the file.
 */
export async function accept(
  v: OpenVault,
  fileId: string,
  decision: Decision,
): Promise<string | null> {
  await refreshExtractions(v, fileId);
  if (!extractionOf(v, fileId)) {
    await v.feed.ingest([fileId]);
    // Somebody else was faster, and what they did is on Drive already.
    if (v.model.files.peek().get(fileId)?.status !== 'inbox') return placeOf(v, fileId);
  }
  const extractionId = await editExtraction(v, fileId, () => {});
  const plan = await buildPlan(v, { fileId, extractionId }, decision);
  await editExtraction(v, fileId, (e, current) => {
    if (!current?.accepted?.v) e.set(['accepted'], plan as unknown as Json);
  });
  await v.docs.flush();
  if (v.docs.state(extractionId).peek() !== 'saved') {
    throw new GoogleError('offline', 0, 'the decision is not saved');
  }
  await refreshExtractions(v, fileId);
  return carryOut(v, fileId);
}

const placeOf = (v: OpenVault, fileId: string): string | null =>
  v.model.files.peek().get(fileId)?.pageId ?? null;

/** Does what was decided about a file. Safe to repeat from any point, on any device. */
async function carryOut(v: OpenVault, fileId: string): Promise<string | null> {
  await v.app.locks.run(`accept:${fileId}`, async () => {
    const extraction = extractionOf(v, fileId);
    const { accepted } = extraction?.doc ?? {};
    if (!extraction || !accepted?.v) return;
    if (!v.model.files.peek().has(fileId)) await v.feed.ingest([fileId]);
    if (v.model.files.peek().has(fileId)) {
      const { id, doc } = extraction;
      const tier = doc.suggestion?.v?.tier ?? null;
      await file(v, fileId, { id, plan: accepted.v, t: accepted.t, tier });
    }
    await dropExtractions(v, fileId);
  });
  return placeOf(v, fileId);
}

interface Accepted {
  /** Of the extraction document. */
  id: string;
  plan: AcceptPlan;
  /** When it was decided. */
  t: string;
  /** What had made the suggestion, or null when nobody had read the document. */
  tier: Suggestion['tier'] | null;
}

async function file(v: OpenVault, fileId: string, accepted: Accepted): Promise<void> {
  const { plan, t } = accepted;
  const { model } = v;
  const pageId = plan.page.id;
  const opened = await openAll(fileId, plan.fields);
  if (plan.page.create) await createPage(v, { ...plan.page.create, id: pageId });
  const page = model.pages.peek().get(pageId);
  if (!page?.can.canEdit) {
    // The record went away in between. The item waits for another decision.
    await editExtraction(v, fileId, (e) => e.del(['accepted']));
    throw noAccess('the record to file into is gone');
  }

  const ofAccount = page.type?.account?.map(({ key }) => key) ?? [];
  const said = opened.find(({ key }) => key === NUMBER && ofAccount.includes(key))?.value;
  const number = typeof said === 'string' ? said : null;

  // Before the move, which gives a file without a type the usual one of the folder.
  await setFileType(v, fileId, plan.docType);
  if (plan.name !== model.item(fileId)?.name) await renameFile(v, fileId, plan.name);
  const { account } = plan;
  const findBills = async () =>
    account ? billsFolderFor(v, { account, fileId, number, pageId, t }) : null;
  const bills = await findBills();
  const dest =
    bills === null ? destOf(v, plan) : ({ to: 'page', pageId, folderId: bills } as const);
  for (const old of replacedBy(v, dest, fileId, plan.docType)) {
    if (old.item.createdTime < t) await moveFile(v, old.id, { to: 'page', pageId });
  }
  await moveFile(v, fileId, dest);
  if (bills !== null) {
    // Another device may have made the same account since, and taken this one away.
    const now = await findBills();
    if (now !== null && now !== bills)
      await moveFile(v, fileId, { to: 'page', pageId, folderId: now });
  }
  if (plan.leave !== undefined && plan.leave !== pageId) await forgetFrom(v, plan.leave, fileId);
  const reminders = await fillIn(v, fileId, { ...accepted, plan: { ...plan, fields: opened } });
  const connections = await connectAll(v, plan);
  await report(v, fileId, accepted, { reminders, connections });
}

/** One event for everything, beside those of each step, which do not name the document. */
async function report(
  v: OpenVault,
  fileId: string,
  { id, plan, tier }: Accepted,
  made: { reminders: string[]; connections: string[] },
): Promise<void> {
  const pages = v.model.pages.peek();
  const own = [
    ...(plan.page.create ? [plan.page.id] : []),
    ...(plan.company ? [plan.company.id] : []),
  ];
  v.log({
    id: await derivedId(`${id}/event`),
    type: 'inbox.accept',
    file: fileId,
    page: plan.page.id,
    created: own.flatMap((pageId) => {
      const { folderId = null, recordId } = pages.get(pageId) ?? {};
      return [folderId, recordId].filter((itemId) => typeof itemId === 'string');
    }),
    data: { tier, fields: plan.fields.map(({ key }) => key), ...made },
  });
}

/** The folder may have gone to the trash since. */
function destOf(v: OpenVault, { dest, page }: AcceptPlan): Extract<FileDest, { to: 'page' }> {
  const root = { to: 'page', pageId: page.id } as const;
  if (dest.to === 'inbox') return root;
  const { folderId } = dest;
  return folderId === undefined || v.model.folders.peek().get(folderId)?.pageId === page.id
    ? dest
    : root;
}

async function openAll(
  fileId: string,
  fields: AcceptPlan['fields'],
): Promise<AcceptPlan['fields']> {
  const opened = await Promise.all(fields.map((field) => openField(fileId, field)));
  return opened.map((field) => {
    if (!field) throw new LockedFields();
    return field;
  });
}

/**
 * Writes nothing over a value that somebody has set or removed since it was decided. Resolves with
 * the IDs of the reminders.
 */
async function fillIn(v: OpenVault, fileId: string, { id, plan, t }: Accepted): Promise<string[]> {
  const page = v.model.pages.peek().get(plan.page.id);
  if (!page?.type) return [];
  const { doc, type } = page;
  const isOpen = (register: Register<unknown> | undefined) => !register || register.t < t;
  // Those of a service account are no fields of the record.
  const isOwn = (field: Field) => !type.account?.some(({ key }) => key === field.key);
  const fields = plan.fields.filter((field) => isOwn(field) && isOpen(doc.fields[field.key]));
  const reminders = await Promise.all(
    plan.reminders.map(async ({ due, ruleId, title }): Promise<[string, Reminder]> => {
      const key = ruleId === null ? await derivedId(`${id}/${title}/${due}`) : `auto:${ruleId}`;
      const rule = type.reminders.find((other) => other.id === ruleId);
      const { notify = ['P0D', 'P7D'], repeat = 'NONE' } = rule ?? {};
      // One that is there already keeps what somebody has changed about it, and gets the new date.
      const known = live(doc.reminders)[key]?.v;
      return [key, { title, notify, repeat, notes: '', auto: ruleId, ...known, due }];
    }),
  );
  const isNew = (key: string) => !live(doc.reminders)[key] && !doc.reminderState[key]?.v;
  const unwanted = type.reminders
    .filter(
      (rule) =>
        fields.some(({ key }) => key === rule.field) &&
        !plan.reminders.some(({ ruleId }) => ruleId === rule.id),
    )
    .map((rule) => `auto:${rule.id}`)
    .filter(isNew);
  await editPage(v, page.id, (e) => {
    for (const { key, value } of fields) e.field(key, value, { src: fileId, by: 'pipeline' });
    // The date calls for a reminder, which would otherwise come by itself.
    for (const key of unwanted) e.reminderState(key, { muted: true });
    e.file(fileId, {
      summary: plan.summary,
      keywords: plan.keywords,
      extracted: Object.fromEntries(
        plan.fields
          .filter(({ sensitive }) => !sensitive)
          .map(({ key, value }) => [key, value as FieldValue]),
      ),
    });
    for (const [key, reminder] of reminders) {
      if (isOpen(doc.reminders[key])) e.reminder(key, reminder);
    }
  });
  return reminders.map(([key]) => key);
}

/** Takes what a document had filled in out of a record it did not belong to. */
async function forgetFrom(v: OpenVault, pageId: string, fileId: string): Promise<void> {
  const page = v.model.pages.peek().get(pageId);
  if (!page?.can.canEdit) return;
  for (const { id } of accountsFrom(v, page, fileId)) await removeAccount(v, pageId, id);
  const keys = filledBy(page, fileId);
  if (keys.length === 0) return;
  const rules = (page.type?.reminders ?? []).filter(({ field }) => keys.includes(field));
  await editPage(v, pageId, (e) => {
    for (const key of keys) e.field(key, null);
    for (const { id } of rules) e.reminder(`auto:${id}`, null);
  });
}

/** The fields of a record whose present value comes from this file. */
export function filledBy({ doc }: Page, fileId: string): string[] {
  return Object.entries(live(doc.fields)).flatMap(([key, { src }]) =>
    src === fileId ? [key] : [],
  );
}

/** The service accounts of a record that were made from this file and surely have no other bill. */
export const accountsFrom = (v: OpenVault, page: Page, fileId: string) =>
  accountsOf(page).filter((account) => {
    const folder = billsFolderOf(v, page.id, account);
    const bills = folder ? filesIn(v, folder.id) : [];
    const isOnly = seesBillsOf(v, page, account) && bills.every(({ id }) => id === fileId);
    return account.from === fileId && isOnly;
  });

/** Resolves with the IDs of the records it is connected to. */
async function connectAll(v: OpenVault, plan: AcceptPlan): Promise<string[]> {
  const others = [...plan.connections];
  if (plan.company) others.push(await contactFor(v, plan.company));
  const pages = () => v.model.pages.peek();
  for (const other of others) {
    const [page, target] = [pages().get(plan.page.id), pages().get(other)];
    const sides = [page?.doc.connections[other], target?.doc.connections[plan.page.id]];
    // One side alone is what an interrupted run leaves. A removal is what somebody has done since.
    const isDone = sides.every(Boolean) || sides.some((side) => side?.del);
    if (!page || !target || isDone) continue;
    const label = likelyLabel(page, target);
    await connect(v, page.id, other, { ...(label !== undefined && { label }) });
  }
  return others;
}

async function contactFor(
  v: OpenVault,
  { id, itemIds, name }: NonNullable<AcceptPlan['company']>,
): Promise<string> {
  const contact = newCompany(name) ?? { type: 'contacts.company', title: name, fields: {} };
  const known = sameRecord(v, contact.type, contact.title);
  return known?.id ?? createPage(v, { ...contact, id, itemIds });
}

/** Finishes what was decided on a device that went away, and trashes what nobody waits for. */
export async function finishAccepts(v: OpenVault, signal: AbortSignal): Promise<void> {
  if (!v.editable.peek()) return;
  let failure: unknown;
  for (const [fileId, { doc }] of extractionsOf(v)) {
    const plan = doc.accepted?.v;
    if (!plan) continue;
    signal.throwIfAborted();
    // Another device can open them, or this one once it is unlocked.
    if (plan.fields.some(({ e }) => e) && !fieldLock.peek()) continue;
    try {
      await refreshExtractions(v, fileId);
      await carryOut(v, fileId);
    } catch (error) {
      if (isPassing(error)) throw error;
      failure ??= error;
    }
  }
  await cleanUp(v, signal);
  if (failure !== undefined) throw failure;
}
