import { FakeGoogle } from '@deedbox/fake-google';
import type { FakeFile, FakeUser } from '@deedbox/fake-google';
import type { App } from '../src/app.ts';
import { testClock } from '../src/core/testing.ts';
import { openVault } from '../src/vault/open.ts';
import type { OpenVault, VaultRef } from '../src/vault/open.ts';
import { openApp } from './device.ts';
import type { DeviceOptions } from './device.ts';

/** Google and the people of a test, on one clock. */
export function world() {
  const clock = testClock();
  const google = new FakeGoogle({ now: () => clock.now() });
  const person = (name: string, o: Parameters<FakeGoogle['user']>[1] = {}) =>
    google.user(`${name}@example.com`, o);
  return {
    clock,
    google,
    person,
    app: (user: FakeUser, o: Partial<DeviceOptions> = {}): Promise<App> =>
      openApp(google, user, { clock, ...o }),
    /** Opens the household on a device of its own, as it stands on Drive. */
    async open(user: FakeUser, ref: VaultRef, o: Partial<DeviceOptions> = {}): Promise<OpenVault> {
      return openVault(await openApp(google, user, { clock, ...o }), ref);
    },
    /** What is on Drive outside the trash, by path. Two items of one path show twice. */
    tree(below = ''): string[] {
      const paths = [...google.files.values()]
        .filter(({ space, trashed }) => space === 'drive' && !trashed)
        .map((file) => pathOf(google, file));
      return paths.filter((path) => path.startsWith(below)).toSorted();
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
