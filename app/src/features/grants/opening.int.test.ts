import { describe, expect, it } from 'vitest';
import { seedVault } from '../../../test/seed.ts';
import type { SeedRole, VaultSpec } from '../../../test/seed.ts';
import { world } from '../../../test/world.ts';
import { openVault } from '../../vault/open.ts';
import type { VaultRef } from '../../vault/open.ts';
import { hasOutgrown, openLaunched } from './opening.ts';
import type { OpenLaunch } from './opening.ts';

const SPEC: VaultSpec = {
  name: 'Moss household',
  pages: [
    { type: 'legal.will', title: 'Will', id: 'will', files: [{ name: 'will.pdf' }] },
    { type: 'family.person', title: 'Pat', id: 'pat', files: [{ name: 'passport.pdf' }] },
  ],
  inbox: [{ name: 'scan.pdf' }],
};
const opened = (ids: string[], resourceKeys = {}): OpenLaunch => ({
  action: 'open',
  ids,
  resourceKeys,
  userId: '7',
});

async function setup(as?: SeedRole) {
  const w = world();
  const bob = w.person('bob');
  const ref = await seedVault(w.google, bob, SPEC, as ? { as } : {});
  const app = await w.app(bob);
  const refs: VaultRef[] = [];
  const households = {
    async open(next: VaultRef) {
      refs.push(next);
      app.vault.value = await openVault(app, next);
    },
  };
  const idOf = (path: string) => w.file(`Moss household/${path}`)?.id ?? path;
  const open = (ids: string[], keys?: Record<string, string>) =>
    openLaunched(app, households, opened(ids, keys));
  return { w, bob, ref, app, refs, open, idOf, households };
}

describe('files opened from Drive', () => {
  it('opens the household and leads to the file, the record or Home', async () => {
    const { open, idOf, refs, ref } = await setup();
    const file = idOf('Legal/Will/will.pdf');
    const record = idOf('Legal/Will/page.json');
    expect(await open([file])).toEqual({ kind: 'opened', path: `/f/${file}`, missing: 0 });
    expect(refs).toEqual([ref]);
    const cases: [string[], string][] = [
      [[record], '/p/will'],
      [[record, file], '/p/will'],
      [[idOf('Legal/Will')], '/p/will'],
      [[record, idOf('Family/Pat/page.json')], '/'],
      [[idOf('Inbox/scan.pdf')], `/inbox/${idOf('Inbox/scan.pdf')}`],
      [[idOf('Legal')], '/'],
    ];
    for (const [ids, path] of cases) {
      expect(await open(ids)).toEqual({ kind: 'opened', path, missing: 0 });
    }
    expect(refs).toHaveLength(1);
  });

  it('gives access to several records at once', async () => {
    const { w, bob, app, open, idOf } = await setup('partial-view');
    const owner = await w.app(w.person('owner'));
    // Added by the owner after Bob had joined, so his app has no access yet.
    const add = async (page: string, name: string) => {
      const made = await owner.drive.copy(idOf(`${page}/page.json`), {
        name,
        parents: [idOf(page)],
      });
      const tags = { 'vf.kind': 'file', 'vf.id': page === 'Legal/Will' ? 'will' : 'pat' };
      await owner.drive.update(made.id, { appProperties: tags });
      return made.id;
    };
    const ids = [await add('Legal/Will', 'a.pdf'), await add('Family/Pat', 'b.pdf')];
    await open([idOf('Legal/Will/page.json')]);
    const files = () => ids.filter((id) => app.vault.value?.model.files.value.has(id));
    expect(await open(ids)).toEqual({ kind: 'out-of-reach' });
    expect(files()).toEqual([]);
    // This is what Open with does.
    w.google.grant(bob, ids);
    expect(await open([...ids, 'gone'])).toEqual({ kind: 'opened', path: '/', missing: 1 });
    expect(files()).toEqual(ids);
  });

  it('sends the resource keys along', async () => {
    const { w, bob, idOf } = await setup();
    const file = idOf('Legal/Will/will.pdf');
    const seen: (string | null)[] = [];
    const app = await w.app(bob, {
      before: (r) => void seen.push(r.headers.get('X-Goog-Drive-Resource-Keys')),
    });
    await openLaunched(app, { open: async () => {} }, opened([file], { [file]: 'key1' }));
    expect(seen).toContain(`${file}/key1`);
  });

  it('leads to the invitation when there is no household yet', async () => {
    const { w, bob, households } = await setup();
    const cleo = w.person('cleo');
    const ref = await seedVault(w.google, cleo, { name: 'Reed household' }, { as: 'partial-view' });
    expect(ref.role).toBe('partial');
    const manifest = w.file(`Reed household/_system/access/${cleo.permissionId}.json`)?.id ?? '';
    // Bob can see it, but it is not his, so it leads to the screen that says so.
    const owner = await w.app(w.person('owner'));
    await w.share(owner, manifest, 'reader', bob);
    const app = await w.app(bob);
    expect(await openLaunched(app, households, opened([manifest]))).toEqual({
      kind: 'opened',
      path: `/join/${manifest}`,
      missing: 0,
    });
  });

  it('tells what it cannot open', async () => {
    const { w, bob, app, open } = await setup();
    expect(await open(['unknown'])).toEqual({ kind: 'out-of-reach' });
    const other = await app.drive.createText({ name: 'x.txt', parents: ['root'] }, 'x');
    expect(await open([other.id])).toEqual({ kind: 'not-ours' });

    const dan = w.person('dan');
    const theirs = await seedVault(w.google, dan, {
      name: 'Dale household',
      inbox: [{ name: 'd.pdf' }],
    });
    const file = w.file('Dale household/Inbox/d.pdf')?.id ?? '';
    await w.share(await w.app(dan), file, 'reader', bob);
    expect(await open([file])).toEqual({ kind: 'not-joined' });
    expect(theirs.role).toBe('owner');
  });

  it('leaves it to the shell to say why a household does not open', async () => {
    const { app, idOf } = await setup();
    const file = idOf('Legal/Will/will.pdf');
    const outcome = await openLaunched(app, { open: async () => {} }, opened([file]));
    expect(outcome).toEqual({ kind: 'opened', path: '/', missing: 0 });
  });

  it('does not hide a failure', async () => {
    const { w, open } = await setup();
    w.google.fail(() => true, 'network', 100);
    await expect(open(['x'])).rejects.toMatchObject({ kind: 'offline' });
  });
});

it('notices when a full member has got at the documents of the household', async () => {
  const { app, ref } = await setup();
  const v = await openVault(app, ref);
  const manifest = (role: string) => ({
    ...v,
    role: 'partial' as const,
    model: { ...v.model, system: () => ({ peek: () => ({ role: { v: role } }) }) as never },
  });
  expect(hasOutgrown(v)).toBe(false);
  expect(hasOutgrown(manifest('partial'))).toBe(false);
  expect(hasOutgrown(manifest('full'))).toBe(true);
  const without = manifest('full');
  expect(hasOutgrown({ ...without, model: { ...without.model, items: () => [] } })).toBe(false);
});
