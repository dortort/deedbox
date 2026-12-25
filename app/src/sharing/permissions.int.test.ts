import { describe, expect, it } from 'vitest';
import { world } from '../../test/world.ts';
import type { World } from '../../test/world.ts';
import type { App } from '../app.ts';
import type { NewPermission } from '../google/drive.ts';
import { grantWithExpiry } from './permissions.ts';

const WEEK = 7 * 86_400_000;

async function setup(o: { workspace?: boolean } = {}) {
  const w = world();
  const ann = await w.app(w.person('ann', o));
  const folder = await ann.drive.createFolder({ name: 'Will', parents: ['root'] });
  const file = await ann.drive.createText({ name: 'will.txt', parents: [folder.id] }, 'text');
  const expiresAt = new Date(w.clock.now() + WEEK).toISOString();
  return { w, ann, folder: folder.id, file: file.id, expiresAt };
}

const bob = (role: 'reader' | 'writer', more: Partial<NewPermission> = {}): NewPermission => ({
  type: 'user',
  role,
  emailAddress: 'bob@example.com',
  ...more,
});

const grant = (w: World, app: App, ...[id, p, expiresAt]: [string, NewPermission, string | null]) =>
  grantWithExpiry(app.drive, id, p, expiresAt, w.clock.now());

describe('grantWithExpiry', () => {
  it('shares without an end', async () => {
    const { w, ann, file } = await setup();
    const made = await grant(w, ann, file, bob('reader', { emailMessage: 'Hello' }), null);
    expect(made).toMatchObject({ enforcedBy: null, emailFailed: false });
    expect(w.google.outbox).toEqual([{ to: 'bob@example.com', fileId: file, message: 'Hello' }]);
  });

  it('lets Drive end the access where it can', async () => {
    const { w, ann, folder, expiresAt } = await setup({ workspace: true });
    const made = await grant(w, ann, folder, bob('reader'), expiresAt);
    expect(made.enforcedBy).toBe('drive');
    expect(Date.parse(made.permission.expirationTime ?? '')).toBe(Date.parse(expiresAt));
  });

  it('shares without an end date when Drive refuses one', async () => {
    const { w, ann, file, expiresAt } = await setup();
    const made = await grant(w, ann, file, bob('reader'), expiresAt);
    expect(made).toMatchObject({ enforcedBy: 'app', emailFailed: false });
    expect(await ann.drive.permissions.list(file)).toHaveLength(2);
    expect(w.google.outbox).toHaveLength(1);
  });

  it('does not ask for what Drive never takes', async () => {
    const { w, ann, folder, expiresAt } = await setup({ workspace: true });
    const before = w.google.requests.length;
    const made = await grant(w, ann, folder, bob('writer'), expiresAt);
    expect(made.enforcedBy).toBe('app');
    const posts = w.google.requests.slice(before).filter(({ method }) => method === 'POST');
    expect(posts).toHaveLength(1);
  });

  it.each([true, false])(
    'treats an email that could not be sent as a success, workspace: %s',
    async (workspace) => {
      const { w, ann, file, expiresAt } = await setup({ workspace });
      const p = bob('reader', { emailAddress: 'Bob@old.invalid' });
      const made = await grant(w, ann, file, p, expiresAt);
      expect(made).toMatchObject({ enforcedBy: workspace ? 'drive' : 'app', emailFailed: true });
      const kept = await ann.drive.permissions.list(file);
      expect(kept.map(({ id }) => id)).toContain(made.permission.id);
      expect(w.google.outbox).toEqual([]);
    },
  );

  it('does not take a policy that forbids sharing for a failed email', async () => {
    const { w, ann, file } = await setup();
    // Bob can read already, and it is the change to writing that is refused.
    await grant(w, ann, file, bob('reader'), null);
    const refusal = {
      error: { code: 400, errors: [{ reason: 'invalidSharingRequest' }], message: 'ACL change' },
    };
    w.google.fail(
      ({ method, url }) => method === 'POST' && url.includes('/permissions'),
      Response.json(refusal, { status: 400 }),
    );
    await expect(grant(w, ann, file, bob('writer'), null)).rejects.toMatchObject({
      reason: 'invalidSharingRequest',
    });
  });

  it('reports other failures', async () => {
    const { w, ann, file, expiresAt } = await setup({ workspace: true });
    const quiet = bob('reader', { emailAddress: 'nobody@nowhere.example', notify: false });
    await expect(grant(w, ann, file, quiet, expiresAt)).rejects.toMatchObject({
      reason: 'invalidSharingRequest',
    });
  });

  it('gives parallel grants on one folder one after the other', async () => {
    const { w, folder, expiresAt } = await setup();
    const active = { now: 0, most: 0 };
    const isWrite = (r: Request) => r.method === 'POST' && r.url.includes('/permissions');
    const ann = await w.app(w.person('ann'), {
      async before(r) {
        if (!isWrite(r)) return;
        active.now += 1;
        active.most = Math.max(active.most, active.now);
        await new Promise((resolve) => setTimeout(resolve, 5));
      },
      after: (r) => {
        if (isWrite(r)) active.now -= 1;
      },
    });
    for (const name of ['bob', 'cleo', 'dan']) w.person(name);
    const made = await Promise.all(
      ['bob', 'cleo', 'dan'].map((name) =>
        grant(w, ann, folder, bob('reader', { emailAddress: `${name}@example.com` }), expiresAt),
      ),
    );
    expect(made.map(({ enforcedBy }) => enforcedBy)).toEqual(['app', 'app', 'app']);
    expect(active.most).toBe(1);
    expect(await ann.drive.permissions.list(folder)).toHaveLength(4);
  });
});
