import type { Probe, ProbeContext, ProbeResult } from '../checks/probe.ts';
import { t } from '../checks/strings.ts';
import type { Drive } from '../google/drive.ts';
import { isMissing } from '../sync/converge.ts';
import { isRefusal } from './sharedDrive.ts';

const PAUSE = 5000;
const TRIES = 3;

/** Types and not interfaces, so that they count as JSON. */
type KeptFile = { fileId: string };
type KeptMember = { driveId: string; email: string };

/** A folder that the person picks in a shared drive, or why there is none. */
async function pickInDrive({
  app,
}: ProbeContext): Promise<{ id: string; driveId: string } | ProbeResult> {
  const [id] = await app.picker.pick({ kind: 'folder', sharedDrives: true });
  if (id === undefined) return { outcome: 'failed', detail: t('nothingPicked') };
  const { driveId } = await app.drive.get(id);
  if (driveId === undefined) return { outcome: 'failed', detail: t('notInDrive') };
  return { id, driveId };
}

async function orRefused(work: () => Promise<ProbeResult>, detail: string): Promise<ProbeResult> {
  try {
    return await work();
  } catch (error) {
    if (!isRefusal(error)) throw error;
    return { outcome: 'refused', detail, data: { status: error.status, reason: error.reason } };
  }
}

async function removeFile({ app: { drive }, state, keep }: ProbeContext): Promise<void> {
  if (state === null) return;
  const { fileId } = state as KeptFile;
  try {
    // A Content manager may not delete for good.
    await drive.update(fileId, { trashed: true });
  } catch (error) {
    if (!isMissing(error)) throw error;
  }
  await keep(null);
}

const changes: Probe = {
  id: 'shared-drive-changes',
  decision: '0009',
  title: () => t('driveChangesTitle'),
  about: () => t('driveChangesAbout'),
  needs: { person: true },
  async run(c) {
    const picked = await pickInDrive(c);
    if ('outcome' in picked) return picked;
    await removeFile(c);
    const { app, keep, signal } = c;
    const { drive } = app;
    const { driveId } = picked;
    return orRefused(async () => {
      const start = await drive.startPageToken(driveId);
      const [id = ''] = await drive.ids(1);
      await keep({ fileId: id } satisfies KeptFile);
      await drive.createText({ id, name: 'Deedbox check.txt', parents: [picked.id] }, 'Check');
      let entries = 0;
      let isListed = false;
      for (let tries = 1; tries <= TRIES && !isListed; tries++) {
        if (tries > 1) await app.clock.sleep(PAUSE, signal);
        entries = 0;
        let next: string | undefined = start;
        while (next !== undefined) {
          const page = await drive.changes(next, driveId);
          entries += page.changes.length;
          isListed ||= page.changes.some(({ fileId }) => fileId === id);
          next = page.next;
        }
      }
      return {
        outcome: isListed ? 'confirmed' : 'refused',
        detail: isListed ? t('driveChangesSeen') : t('driveChangesMissing'),
        data: { entries, isListed },
      };
    }, t('driveChangesRefused'));
  },
  cleanup: removeFile,
};

async function memberWith(drive: Drive, driveId: string, email: string) {
  const members = await drive.permissions.list(driveId);
  const isSame = (address = '') => address.toLowerCase() === email.toLowerCase();
  return { n: members.length, found: members.find(({ emailAddress }) => isSame(emailAddress)) };
}

async function removeMember({ app: { drive }, state, keep }: ProbeContext): Promise<void> {
  if (state === null) return;
  const { driveId, email } = state as KeptMember;
  const { found } = await memberWith(drive, driveId, email);
  if (found) await drive.permissions.delete(driveId, found.id);
  await keep(null);
}

const members: Probe = {
  id: 'shared-drive-members',
  decision: '0010',
  title: () => t('driveMembersTitle'),
  about: () => t('driveMembersAbout'),
  needs: { input: () => t('otherAddress'), person: true },
  async run(c) {
    const { app, input, keep } = c;
    const { permissions } = app.drive;
    const picked = await pickInDrive(c);
    if ('outcome' in picked) return picked;
    await removeMember(c);
    const { driveId } = picked;
    let listed = 0;
    let isMember = false;
    const refused = await orRefused(async () => {
      const { n, found } = await memberWith(app.drive, driveId, input);
      listed = n;
      isMember = found !== undefined;
      return { outcome: 'confirmed', detail: '' };
    }, t('driveMembersHidden'));
    if (refused.outcome === 'refused') return refused;
    // The clean-up would take away an access that somebody has given.
    if (isMember) return { outcome: 'failed', detail: t('driveMembersKnown') };
    await keep({ driveId, email: input } satisfies KeptMember);
    return orRefused(async () => {
      const role = 'fileOrganizer';
      const given = { type: 'user', role, emailAddress: input, notify: false } as const;
      await permissions.create(driveId, given);
      const received = (await memberWith(app.drive, driveId, input)).found?.role ?? null;
      return {
        outcome: received === role ? 'confirmed' : 'refused',
        detail: received === role ? t('driveMembersManager') : t('driveMembersOther'),
        data: { listed, role: received },
      };
    }, t('driveMembersRefused'));
  },
  cleanup: removeMember,
};

export default [changes, members];
