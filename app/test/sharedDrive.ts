import type { FakeGoogle, FakeUser } from '@deedbox/fake-google';

const API = 'https://www.googleapis.com/drive/v3';

export interface SharedDrive {
  id: string;
  folderId: string;
  /** Resolves to the ID of the permission. */
  add(email: string, role?: string, on?: string): Promise<string>;
}

/** As the person would do it in Google Drive: a drive "Rivers" with a folder "Papers" in it. */
export async function sharedDrive(
  google: FakeGoogle,
  boss: FakeUser,
  o: { granted?: boolean } = {},
): Promise<SharedDrive> {
  const send = google.fetchFor(boss, ['drive']);
  const post = async (path: string, body: object) => {
    const headers = { 'content-type': 'application/json' };
    const init = { method: 'POST', headers, body: JSON.stringify(body) };
    return (await (await send(`${API}/${path}`, init)).json()) as { id: string };
  };
  const { id } = await post('drives?requestId=1', { name: 'Rivers' });
  const mimeType = 'application/vnd.google-apps.folder';
  const folder = { name: 'Papers', mimeType, parents: [id] };
  const { id: folderId } = await post('files?supportsAllDrives=true', folder);
  if (o.granted !== false) google.grant(boss, [folderId]);
  return {
    id,
    folderId,
    async add(email, role = 'fileOrganizer', on = id) {
      const permission = { type: 'user', role, emailAddress: email };
      const query = 'supportsAllDrives=true&sendNotificationEmail=false';
      return (await post(`files/${on}/permissions?${query}`, permission)).id;
    },
  };
}
