import type { Person } from '../contract/client.ts';
import { DRIVE, send } from '../contract/client.ts';
import { FakeGoogle, type FakeUser } from '../index.ts';

export const DAY = 86_400_000;

export interface Someone extends Person {
  user: FakeUser;
  email: string;
  id: string;
  /** The same person with the `drive` scope, as in Google's own interface. */
  all: Person;
}

/** A fake with a clock that only `advance` moves. */
export function world(start = Date.parse('2027-01-01T12:00:00Z')) {
  let now = start;
  const google = new FakeGoogle({ now: () => now });
  return {
    google,
    now: () => now,
    advance: (ms: number) => void (now += ms),
    in: (ms: number) => new Date(now + ms).toISOString(),
    person(email: string, o: Parameters<FakeGoogle['user']>[1] = {}): Someone {
      const user = google.user(email, o);
      return {
        user,
        email,
        id: user.permissionId,
        fetch: google.fetchFor(user),
        all: { fetch: google.fetchFor(user, ['drive']) },
      };
    },
  };
}

export async function sharedDrive(
  owner: Someone,
  members: Record<string, Someone> = {},
  restrictions: Record<string, boolean> = {},
): Promise<string> {
  const query = { requestId: crypto.randomUUID() };
  const json = { name: 'Household' };
  const { id } = (await send(owner.all, 'POST', `${DRIVE}/drives`, { query, json })).body;
  for (const [role, member] of Object.entries(members)) {
    await send(owner.all, 'POST', `${DRIVE}/files/${id}/permissions`, {
      query: { supportsAllDrives: true },
      json: { type: 'user', role, emailAddress: member.email },
    });
  }
  await send(owner.all, 'PATCH', `${DRIVE}/drives/${id}`, { json: { restrictions } });
  return id;
}
