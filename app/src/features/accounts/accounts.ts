import { GoogleError } from '../../google/http.ts';
import { isMissing } from '../../sync/converge.ts';
import { live } from '../../sync/registers.ts';
import type { ServiceAccount } from '../../vault/formats.ts';
import type { Page, VaultFile, VaultFolder } from '../../vault/model.ts';
import type { OpenVault } from '../../vault/open.ts';
import { createFolder, moveFile, renameFolder } from '../../vault/ops/files.ts';
import { editPage } from '../../vault/ops/pages.ts';

export interface Account extends ServiceAccount {
  id: string;
}

export function accountsOf(page: Page): Account[] {
  return Object.entries(live(page.doc.accounts))
    .flatMap(([id, { v }]) => (v ? [{ id, ...v }] : []))
    .toSorted((a, b) => a.name.localeCompare(b.name) || (a.id < b.id ? -1 : 1));
}

function pageOf(v: OpenVault, pageId: string): Page {
  const page = v.model.pages.peek().get(pageId);
  if (!page) throw new GoogleError('no-access', 404, 'page not found');
  return page;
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
  const made = await v.app.locks.run(`account:${accountId}`, async () => {
    const account = accountsOf(pageOf(v, pageId)).find(({ id }) => id === accountId);
    if (!account) throw new GoogleError('no-access', 404, 'account not found');
    const known = billsFolderOf(v, pageId, account);
    if (known) return known.id;

    const make = (id: string) => createFolder(v, pageId, account.name, { accountId, id });
    if (account.folderId !== null && (await isUsable(v, account.folderId))) {
      try {
        return await make(account.folderId);
      } catch (error) {
        // Drive never takes the ID of a folder again that was deleted for good.
        if (!isMissing(error)) throw error;
      }
    }
    const [folderId = ''] = await v.app.drive.ids(1);
    const { name, notes, serviceType } = account;
    const entry = { name, notes, serviceType, folderId };
    await editPage(v, pageId, (e) => e.account(accountId, entry));
    return make(folderId);
  });
  return made ?? '';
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
  } else if (canMake) await ensureBillsFolder(v, pageId, accountId);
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
