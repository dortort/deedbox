import { isMissing } from '../../sync/converge.ts';
import { live } from '../../sync/registers.ts';
import type { ServiceAccount } from '../formats.ts';
import type { Page, VaultFile, VaultFolder } from '../model.ts';
import type { OpenVault } from '../open.ts';
import { createFolder, moveFile, renameFolder } from './files.ts';
import { editPage } from './pages.ts';
import { noAccess, pageOf } from './record.ts';

export interface Account extends ServiceAccount {
  id: string;
}

const entryOf = ({ id: _, ...entry }: Account): ServiceAccount => entry;

export function accountsOf(page: Page): Account[] {
  return Object.entries(live(page.doc.accounts))
    .flatMap(([id, { v }]) => (v ? [{ id, ...v }] : []))
    .toSorted((a, b) => a.name.localeCompare(b.name) || (a.id < b.id ? -1 : 1));
}

/** Two devices can each have made one, so the folder may know the account and not the reverse. */
export function billsFolderOf(v: OpenVault, pageId: string, account: Account): VaultFolder | null {
  const folders = [...v.model.folders.value.values()].filter((found) => found.pageId === pageId);
  return (
    folders.find(({ id }) => id === account.folderId) ??
    folders.find(({ accountId }) => accountId === account.id) ??
    null
  );
}

/**
 * Whether this device sees every bill of an account. What somebody else has added and this person
 * has not picked is in the record all the same. Of their own files, one that is not here is gone.
 */
export function seesBillsOf(v: OpenVault, { doc }: Page, { folderId, id }: Account): boolean {
  const { files, folders } = v.model;
  const made = Object.entries(live(doc.folders)).filter(
    ([key, { v: entry }]) => key === folderId || entry?.accountId === id,
  );
  const others = Object.entries(live(doc.files)).filter(
    ([, { v: entry }]) => entry?.linkedFrom === undefined && entry?.addedBy !== v.me,
  );
  return (
    made.every(([key]) => folders.value.has(key)) && others.every(([key]) => files.value.has(key))
  );
}

/** Newest first. */
export function filesIn(v: OpenVault, folderId: string): VaultFile[] {
  return [...v.model.files.value.values()]
    .filter((file) => file.folderId === folderId)
    .toSorted((a, b) => (a.item.createdTime > b.item.createdTime ? -1 : 1));
}

/** The files of a record that are in no account's folder. */
export function looseFiles(v: OpenVault, page: Page): VaultFile[] {
  const taken = new Set(accountsOf(page).map((account) => billsFolderOf(v, page.id, account)?.id));
  return [...v.model.files.value.values()]
    .filter((file) => file.pageId === page.id && file.can.canEdit)
    .filter(({ folderId }) => folderId === null || !taken.has(folderId))
    .toSorted((a, b) => a.item.name.localeCompare(b.item.name));
}

export function canHaveFolders(v: OpenVault, page: Page): boolean {
  const folder = page.folderId === null ? undefined : v.model.item(page.folderId);
  return folder?.capabilities.canAddChildren ?? false;
}

/** An ID can only be used while there is nothing in the trash or deleted for good under it. */
async function isUsable(v: OpenVault, folderId: string): Promise<boolean> {
  // The model knows it, and still does not show it: somebody has removed it.
  if (v.model.item(folderId)) return false;
  try {
    return !(await v.app.drive.get(folderId)).trashed;
  } catch (error) {
    if (isMissing(error)) return true;
    throw error;
  }
}

/**
 * The folder for the bills of an account, made when there is none. Its ID is written down before
 * anything is made with it, so an interrupted run goes on with the same one.
 */
export async function ensureBillsFolder(
  v: OpenVault,
  pageId: string,
  accountId: string,
): Promise<string> {
  return (await billsFolder(v, pageId, accountId, true)) ?? '';
}

/**
 * The same for when nobody has asked for a folder. Null when there may be one that this person has
 * not picked: another one in its place would take the account away from its bills.
 */
export const reachBillsFolder = (
  v: OpenVault,
  pageId: string,
  accountId: string,
): Promise<string | null> => billsFolder(v, pageId, accountId, false);

async function billsFolder(
  v: OpenVault,
  pageId: string,
  accountId: string,
  isAsked: boolean,
): Promise<string | null> {
  const found = await v.app.locks.run(`account:${accountId}`, async () => {
    const page = pageOf(v, pageId);
    const account = accountsOf(page).find(({ id }) => id === accountId);
    if (!account) throw noAccess('account not found');
    const known = billsFolderOf(v, pageId, account);
    if (known) return known.id;

    const make = (id: string) => createFolder(v, pageId, account.name, { accountId, id });
    if (account.folderId !== null && (await isUsable(v, account.folderId))) {
      try {
        return await make(account.folderId);
      } catch (error) {
        // Drive never takes the ID of a folder again that was deleted for good.
        if (!isMissing(error)) throw error;
        if (!isAsked && !page.doc.folders[account.folderId]?.del) return null;
      }
    }
    const [folderId = ''] = await v.app.drive.ids(1);
    await editPage(v, pageId, (e) => e.account(accountId, { ...entryOf(account), folderId }));
    return make(folderId);
  });
  return found ?? null;
}

export interface AccountInput {
  name: string;
  serviceType: string;
  notes: string;
  /** Left out when it was not changed, which a locked number cannot be. */
  number?: string;
}

/** Can be repeated with the same ID after an interruption. */
export async function saveAccount(
  v: OpenVault,
  pageId: string,
  accountId: string,
  { number, ...input }: AccountInput,
): Promise<void> {
  const page = pageOf(v, pageId);
  const before = accountsOf(page).find(({ id }) => id === accountId);
  const folder = before && billsFolderOf(v, pageId, before);
  const canMake = canHaveFolders(v, page);
  const folderId =
    folder?.id ?? before?.folderId ?? (canMake ? ((await v.app.drive.ids(1))[0] ?? null) : null);
  await editPage(v, pageId, (e) => {
    e.account(accountId, { ...input, folderId });
    if (number !== undefined) e.accountNumber(accountId, number || null);
  });
  if (folder) {
    // A folder that somebody has given a name of its own keeps it.
    if (folder.name === before.name && folder.can.canEdit) {
      await renameFolder(v, folder.id, input.name);
    }
  } else if (canMake) await reachBillsFolder(v, pageId, accountId);
}

/** The bills stay where they are, in what is then an ordinary folder. */
export async function removeAccount(
  v: OpenVault,
  pageId: string,
  accountId: string,
): Promise<void> {
  const page = pageOf(v, pageId);
  const folders = Object.entries(live(page.doc.folders)).filter(
    ([, { v: entry }]) => entry?.accountId === accountId,
  );
  await editPage(v, pageId, (e) => {
    e.account(accountId, null);
    for (const [id] of folders) e.folder(id, {});
  });
}

/** Files that are there already are left alone, so a run that failed halfway can be repeated. */
export async function moveBills(
  v: OpenVault,
  pageId: string,
  accountId: string,
  fileIds: readonly string[],
): Promise<void> {
  const folderId = await ensureBillsFolder(v, pageId, accountId);
  for (const id of fileIds) await moveFile(v, id, { to: 'page', pageId, folderId });
}
