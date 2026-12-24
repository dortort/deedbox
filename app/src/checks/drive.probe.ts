import type { App } from '../app.ts';
import { filesUrl } from '../google/drive.ts';
import { GoogleError } from '../google/http.ts';
import { formatInstant } from '../i18n/format.ts';
import type { Probe, ProbeContext, ProbeResult } from './probe.ts';
import { t } from './strings.ts';

const TEXT = 'text/plain';
const HOUR = 3_600_000;
/** Google takes an upload in parts of this size. */
const PART = 256 * 1024;

const isRefusal = (error: unknown): error is GoogleError =>
  error instanceof GoogleError && (error.status === 400 || error.status === 403);

async function twoVersions({ app: { drive }, folder }: ProbeContext, name: string) {
  const parents = [await folder()];
  const first = await drive.createText({ name, parents, mimeType: TEXT }, 'first');
  const second = await drive.replaceText(first.id, 'second', TEXT);
  return { id: first.id, first: first.headRevisionId, second: second.headRevisionId };
}

const drives: Probe = {
  id: 'drives',
  decision: '0009',
  title: () => t('drivesTitle'),
  about: () => t('drivesAbout'),
  async run({ app }) {
    const { canCreateDrives, storageQuota } = await app.drive.about();
    const answered = typeof canCreateDrives === 'boolean';
    return {
      outcome: answered ? 'confirmed' : 'refused',
      detail: !answered ? t('drivesMissing') : canCreateDrives ? t('drivesYes') : t('drivesNo'),
      data: {
        canCreateDrives: canCreateDrives ?? null,
        hasStorageLimit: storageQuota.limit !== undefined,
      },
    };
  },
};

const date: Probe = {
  id: 'date',
  decision: '0012',
  title: () => t('dateTitle'),
  about: () => t('dateAbout'),
  async run({ app: { http, clock } }) {
    const response = await http.send({
      url: 'https://www.googleapis.com/drive/v3/about',
      query: { fields: 'kind' },
    });
    const header = response.headers.get('Date');
    if (header === null) return { outcome: 'refused', detail: t('dateHidden') };
    const seconds = Math.round((Date.parse(header) - clock.now()) / 1000);
    return {
      outcome: 'confirmed',
      detail: t('dateSeen', { n: Math.abs(seconds) }),
      data: { date: header, secondsAhead: seconds },
    };
  },
};

const upload: Probe = {
  id: 'upload',
  decision: '0015',
  title: () => t('uploadTitle'),
  about: () => t('uploadAbout'),
  async run({ app, folder, signal }) {
    const size = PART + 1;
    const file = new Blob([new Uint8Array(size)], { type: TEXT });
    const response = await app.http.send({
      method: 'POST',
      url: filesUrl(),
      query: { uploadType: 'resumable' },
      headers: { 'X-Upload-Content-Type': TEXT, 'X-Upload-Content-Length': String(size) },
      json: { name: 'Upload.txt', parents: [await folder()] },
      signal,
    });
    const url = response.headers.get('Location');
    if (url === null) {
      return { outcome: 'refused', detail: t('uploadNoLocation'), data: { location: false } };
    }
    const Authorization = `Bearer ${await app.auth.token(signal)}`;
    const send = (from: number, body: Blob) => {
      const range = `bytes ${from}-${from + body.size - 1}/${size}`;
      const headers = { Authorization, 'Content-Range': range };
      return app.upload.put({ method: 'PUT', url, headers, body, signal });
    };
    const part = await send(0, file.slice(0, PART));
    const range = part.header('Range');
    // Finished, because an open session would stay with Google for a week.
    const { status } = await send(PART, file.slice(PART));
    return {
      outcome: range === null ? 'refused' : 'confirmed',
      detail: range === null ? t('uploadNoRange') : t('uploadSeen'),
      data: { location: true, range, partStatus: part.status, lastStatus: status },
    };
  },
};

const history: Probe = {
  id: 'history',
  decision: '0017',
  title: () => t('historyTitle'),
  about: () => t('historyAbout'),
  async run(c) {
    const { drive } = c.app;
    const { id, first, second } = await twoVersions(c, 'History.txt');
    if (first === undefined || first === second) {
      return { outcome: 'refused', detail: t('historyNoHead'), data: { headMoves: false } };
    }
    const listed = (await drive.revisions(id)).some((revision) => revision.id === first);
    const read = async () =>
      (await (await drive.content(id, { revisionId: first })).text()) === 'first';
    const data = { headMoves: true, listed };
    try {
      if (await read()) {
        return { outcome: 'confirmed', detail: t('historyOpen'), data: { ...data, kept: false } };
      }
    } catch (error) {
      if (!isRefusal(error)) throw error;
      const { status, reason } = error;
      await drive.keepRevision(id, first, true);
      if (await read()) {
        return {
          outcome: 'confirmed',
          detail: t('historyKept'),
          data: { ...data, kept: true, status, reason },
        };
      }
    }
    return { outcome: 'refused', detail: t('historyOther'), data };
  },
};

const keepForever: Probe = {
  id: 'keep-forever',
  decision: '0017',
  title: () => t('keepTitle'),
  about: () => t('keepAbout'),
  async run(c) {
    const { drive } = c.app;
    const { id, first = '' } = await twoVersions(c, 'Keep Forever.txt');
    await drive.keepRevision(id, first, true);
    try {
      await drive.keepRevision(id, first, false);
    } catch (error) {
      if (!isRefusal(error)) throw error;
      const { status, reason } = error;
      return { outcome: 'refused', detail: t('keepRefused'), data: { status, reason } };
    }
    const kept = (await drive.revisions(id)).find((revision) => revision.id === first);
    const cleared = kept?.keepForever === false;
    return {
      outcome: cleared ? 'confirmed' : 'refused',
      detail: cleared ? t('keepCleared') : t('keepIgnored'),
      data: { keepForever: kept?.keepForever ?? null },
    };
  },
};

/** A type and not an interface, so that it counts as JSON. */
type Expiring = { fileId: string; permissionId: string; endsAt: string };

async function lookAgain({ app, keep }: ProbeContext, s: Expiring): Promise<ProbeResult> {
  const permissions = await app.drive.permissions.list(s.fileId);
  const minutes = Math.floor((googleNow(app) - Date.parse(s.endsAt)) / 60_000);
  const isGone = permissions.every(({ id }) => id !== s.permissionId);
  if (isGone) await keep(null);
  return {
    outcome: isGone ? 'confirmed' : 'refused',
    detail: isGone ? t('expiryGone', { n: minutes }) : t('expiryStill', { n: minutes }),
    data: { minutesAfterEnd: minutes, isGone },
  };
}

const googleNow = ({ clock, http }: App) => clock.now() + http.serverOffset();

const expiry: Probe = {
  id: 'expiry',
  decision: '0003',
  title: () => t('expiryTitle'),
  about: () => t('expiryAbout'),
  needs: { input: () => t('otherAddress') },
  async run(c) {
    const { app, folder, input, keep } = c;
    const before = c.state as Expiring | null;
    if (before && googleNow(app) >= Date.parse(before.endsAt)) return lookAgain(c, before);
    const parents = [await folder()];
    const { id: fileId } = await app.drive.createText({ name: 'Expiry.txt', parents }, 'Expiry');
    const endsAt = new Date(googleNow(app) + HOUR).toISOString();
    try {
      const { id: permissionId, expirationTime } = await app.drive.permissions.create(fileId, {
        type: 'user',
        role: 'reader',
        emailAddress: input,
        notify: false,
        expirationTime: endsAt,
      });
      if (expirationTime === undefined) return { outcome: 'refused', detail: t('expiryIgnored') };
      await keep({ fileId, permissionId, endsAt });
      return {
        outcome: 'confirmed',
        detail: t('expiryTaken', { time: formatInstant(expirationTime) }),
        data: { asked: endsAt, given: expirationTime },
      };
    } catch (error) {
      if (!isRefusal(error)) throw error;
      const { status, reason } = error;
      return { outcome: 'refused', detail: t('expiryRefused'), data: { status, reason } };
    }
  },
};

export default [drives, date, upload, history, keepForever, expiry];
