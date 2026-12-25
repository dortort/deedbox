import { GoogleError } from '../google/http.ts';
import { isMissing } from '../sync/converge.ts';
import { knownAccounts, matchAccount } from '../suggest/accounts.ts';
import type { KnownAccount } from '../suggest/accounts.ts';
import { openSealed } from '../vault/fieldLock.ts';
import { collect } from '../vault/find.ts';
import type { AcceptPlan, Register } from '../vault/formats.ts';
import type { Page } from '../vault/model.ts';
import type { OpenVault } from '../vault/open.ts';
import {
  accountsOf,
  moveBills,
  reachBillsFolder,
  removeAccount,
  seesBillsOf,
} from '../vault/ops/accounts.ts';
import type { Account } from '../vault/ops/accounts.ts';
import { editPage } from '../vault/ops/pages.ts';
import { pageOf } from '../vault/ops/record.ts';

interface Bill {
  account: NonNullable<AcceptPlan['account']>;
  number: string | null;
  fileId: string;
  pageId: string;
  /** When it was decided. */
  t: string;
}

/**
 * The folder of the service account that a bill goes to, with the account made or completed first.
 * Null when somebody has removed the account since it was decided, or its folder is out of reach.
 * Safe to repeat.
 */
export async function billsFolderFor(v: OpenVault, bill: Bill): Promise<string | null> {
  const { pageId } = bill;
  const accountId = await v.app.locks.run(`accounts:${pageId}`, async () =>
    writeAccount(v, await fresh(v, pageId), bill),
  );
  return accountId ? reachBillsFolder(v, pageId, accountId) : null;
}

/** The record as it is on Drive, with everything from here in it. */
async function fresh(v: OpenVault, pageId: string): Promise<Page> {
  const { recordId } = pageOf(v, pageId);
  await v.docs.flush();
  if (v.docs.state(recordId).peek() !== 'saved') {
    throw new GoogleError('offline', 0, 'the account is not saved');
  }
  await v.feed.ingest([recordId]);
  const page = pageOf(v, pageId);
  await openSealed(page);
  return page;
}

const entryOf = ({ id: _, number: __, ...entry }: KnownAccount) => entry;

async function writeAccount(
  v: OpenVault,
  page: Page,
  { account, fileId, number, t }: Bill,
): Promise<string | null> {
  const { create, serviceType } = account;
  const { accountNumbers, accounts } = page.doc;
  const known = knownAccounts(page);
  let target = known.find(({ id }) => id === account.id);
  if (!target && !create?.isApart) {
    const match = matchAccount(known, { number, service: serviceType || null });
    if (typeof match === 'object') target = known.find(({ id }) => id === match.id);
  }
  // One that was there and is not any more was removed by somebody.
  if (!target && (!create || accounts[account.id])) return null;

  const id = target?.id ?? account.id;
  const isOpen = (register: Register<unknown> | undefined) => !register || register.t < t;
  const needsNumber = target === undefined || target.number.state === 'empty';
  const newNumber = needsNumber && isOpen(accountNumbers[id]) ? number : null;
  const needsService = target?.serviceType === '' && serviceType !== '' && isOpen(accounts[id]);
  if (target && !needsService && newNumber === null) return id;
  await editPage(v, page.id, (e) => {
    if (target) {
      if (needsService) e.account(id, { ...entryOf(target), serviceType });
    } else if (create) {
      const { folderId, isApart, name } = create;
      e.account(id, {
        name,
        serviceType,
        folderId,
        notes: '',
        from: fileId,
        ...(isApart && { isApart }),
      });
    }
    if (newNumber !== null) e.accountNumber(id, newNumber);
  });
  return id;
}

interface Twins {
  keep: KnownAccount;
  drop: KnownAccount;
}

const isJoinable = ({ from, isApart }: Account) => from !== undefined && !isApart;

/** Every device keeps the one with the lower ID, so none of them undoes what another does. */
function twinsOn(v: OpenVault, page: Page): Twins | undefined {
  const made = knownAccounts(page)
    .filter((one) => isJoinable(one) && seesBillsOf(v, page, one))
    .toSorted((a, b) => (a.id < b.id ? -1 : 1));
  return made
    .flatMap((keep, i) => made.slice(i + 1).map((drop) => ({ keep, drop })))
    .find(({ keep, drop }) => isTwin(keep, drop));
}

/**
 * Two devices can each make an account from a bill before they know of each other. Of two writes
 * at one moment Drive keeps one, and the other is made good a minute later. So neither device may
 * see both accounts while it files, and whoever sees them first, with all bills, makes one of them.
 */
export async function joinAccounts(v: OpenVault, signal: AbortSignal): Promise<void> {
  for (const { id } of v.model.pages.peek().values()) {
    signal.throwIfAborted();
    const page = v.model.pages.peek().get(id);
    if (!page?.can.canEdit || accountsOf(page).filter(isJoinable).length < 2) continue;
    await openSealed(page);
    if (!twinsOn(v, page)) continue;
    await v.app.locks.run(`accounts:${id}`, async () => {
      let twins = twinsOn(v, await fresh(v, id));
      while (twins) {
        await join(v, id, twins);
        twins = twinsOn(v, await fresh(v, id));
      }
    });
  }
}

function isTwin(keep: KnownAccount, { number, serviceType }: KnownAccount): boolean {
  if (number.state === 'locked') return false;
  const said = { number: number.state === 'value' ? number.v : null, service: serviceType || null };
  return typeof matchAccount([keep], said) === 'object';
}

async function join(v: OpenVault, pageId: string, { drop, keep }: Twins): Promise<void> {
  const number = keep.number.state === 'empty' && drop.number.state === 'value';
  const service = !keep.serviceType && drop.serviceType;
  await editPage(v, pageId, (e) => {
    if (service) e.account(keep.id, { ...entryOf(keep), serviceType: service });
    if (number && drop.number.state === 'value') e.accountNumber(keep.id, drop.number.v);
  });
  await takeBills(v, pageId, keep, drop);
  await removeAccount(v, pageId, drop.id);
  await v.docs.flush();
  // The other device looks for its account again after it has moved its bill, so one of both sees it.
  await takeBills(v, pageId, keep, drop);
}

/** The folder stays, because the other device may be about to put its bill there. */
async function takeBills(
  v: OpenVault,
  pageId: string,
  keep: KnownAccount,
  { folderId }: KnownAccount,
): Promise<void> {
  if (folderId === null) return;
  const options = v.driveId === null ? {} : { driveId: v.driveId };
  const found = await collect(v.app.drive.list(`'${folderId}' in parents`, options)).catch(
    (error: unknown) => {
      if (isMissing(error)) return [];
      throw error;
    },
  );
  await v.feed.ingest(found);
  const files = v.model.files.peek();
  const bills = found.map(({ id }) => id).filter((id) => files.get(id)?.pageId === pageId);
  if (bills.length > 0) await moveBills(v, pageId, keep.id, bills);
}
