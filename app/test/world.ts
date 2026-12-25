import { FakeGoogle } from '@deedbox/fake-google';
import type { FakeFile, FakeUser } from '@deedbox/fake-google';
import type { App } from '../src/app.ts';
import { testClock } from '../src/core/testing.ts';
import { openVault } from '../src/vault/open.ts';
import type { OpenVault, VaultRef } from '../src/vault/open.ts';
import { openApp } from './device.ts';
import type { DeviceOptions } from './device.ts';

interface Dying {
  /** Requests are not counted until it is armed. */
  state: { armed: boolean; dead: boolean };
}

/** Google and the people of a test, on one clock. */
export function world() {
  const clock = testClock();
  const google = new FakeGoogle({ now: () => clock.now() });
  const person = (name: string, o: Parameters<FakeGoogle['user']>[1] = {}) =>
    google.user(`${name}@example.com`, o);
  const isWithin = (file: FakeFile | undefined, top: string): boolean =>
    file !== undefined &&
    (file.id === top || isWithin(google.files.get(file.parents[0] ?? ''), top));
  /** Whether Google lets somebody open an item, whatever Deedbox believes. */
  const canOpen = async (user: FakeUser, id: string): Promise<boolean> => {
    const url = `https://www.googleapis.com/drive/v3/files/${id}?supportsAllDrives=true`;
    return (await google.fetchFor(user, ['drive'])(url)).ok;
  };
  return {
    clock,
    google,
    person,
    canOpen,
    /** Gives this person's Deedbox everything they can open, as the Picker does at the end of joining. */
    async pickAll(user: FakeUser): Promise<string[]> {
      const items = [...google.files.values()].filter(({ space }) => space === 'drive');
      const open = await Promise.all(items.map(({ id }) => canOpen(user, id)));
      const ids = items.filter((_, i) => open[i]).map(({ id }) => id);
      google.grant(user, ids);
      return ids;
    },
    app: (user: FakeUser, o: Partial<DeviceOptions> = {}): Promise<App> =>
      openApp(google, user, { clock, ...o }),
    /** Opens the household on a device of its own, as it stands on Drive. */
    async open(user: FakeUser, ref: VaultRef, o: Partial<DeviceOptions> = {}): Promise<OpenVault> {
      return openVault(await openApp(google, user, { clock, ...o }), ref);
    },
    /** With a grant for what is in there now, as after the Picker. */
    async share(app: App, id: string, role: 'reader' | 'writer', user: FakeUser): Promise<void> {
      const permission = { type: 'user', role, emailAddress: user.email, notify: false } as const;
      await app.drive.permissions.create(id, permission);
      const inside = [...google.files.values()].filter((file) => isWithin(file, id));
      google.grant(
        user,
        inside.map((file) => file.id),
      );
    },
    /** A connection that dies at the nth Drive request, before or after Drive has acted on it. */
    dying(n: number, answered: boolean): Pick<DeviceOptions, 'before' | 'after'> & Dying {
      let count = 0;
      const state = { armed: true, dead: false };
      const reach = (r: Request) => {
        const isDrive = r.url.includes('/drive/v3/') && !r.url.includes('/about');
        if (state.dead || (state.armed && isDrive && (count += 1) === n)) {
          state.dead = true;
          throw new TypeError('fetch failed');
        }
      };
      return {
        state,
        before(r) {
          if (!answered || state.dead) reach(r);
        },
        after(r) {
          if (answered) reach(r);
        },
      };
    },
    /** What is on Drive outside the trash, by path. Two items of one path show twice. */
    tree(below = ''): string[] {
      const paths = [...google.files.values()]
        .filter(({ space, trashed }) => space === 'drive' && !trashed)
        .map((file) => pathOf(google, file));
      return paths.filter((path) => `${path}/`.startsWith(below && `${below}/`)).toSorted();
    },
    file(path: string): FakeFile | undefined {
      return [...google.files.values()].find(
        (file) => file.space === 'drive' && !file.trashed && pathOf(google, file) === path,
      );
    },
    json<T>(path: string): T {
      const file = [...google.files.values()].find((found) => pathOf(google, found) === path);
      return JSON.parse(new TextDecoder().decode(file?.content)) as T;
    },
  };
}

export type World = ReturnType<typeof world>;

function pathOf(google: FakeGoogle, file: FakeFile): string {
  const parent = google.files.get(file.parents[0] ?? '');
  return parent ? `${pathOf(google, parent)}/${file.name}` : file.name;
}
