import type { FakeUser } from '@deedbox/fake-google';
import { beforeEach, describe, expect, it } from 'vitest';
import { seedVault } from '../../../test/seed.ts';
import type { SeedRole } from '../../../test/seed.ts';
import { world } from '../../../test/world.ts';
import type { World } from '../../../test/world.ts';
import type { App } from '../../app.ts';
import { panelsFor } from '../../features.ts';
import type { ActivityEvent } from '../../vault/formats.ts';
import { findVaults, openVault } from '../../vault/open.ts';
import { exportPrivate } from './exportPrivate.ts';
import settings from './feature.ts';

const SPEC = { name: 'Rivers household', pages: [{ type: 'family.person', title: 'Ann' }] };

let w: World;
let sam: FakeUser;
beforeEach(() => {
  w = world();
  sam = w.person('sam');
});

async function home(as?: SeedRole) {
  await seedVault(w.google, sam, SPEC, as && { as });
  const app = await w.app(sam);
  const [ref] = await findVaults(app);
  if (!ref) throw new Error('no household');
  const v = await openVault(app, ref);
  app.vault.value = v;
  await w.clock.advance(60_000);
  return { app, v };
}

/** Other packages add sections of their own. */
const OWN = ['household', 'appearance', 'account', 'about', 'delete-household'];
const shown = (vault: App['vault']['value']) =>
  panelsFor('settings.section', { vault })
    .map(({ id }) => id)
    .filter((id) => OWN.includes(id));

describe('what each role sees in Settings', () => {
  it.each<[SeedRole | undefined, boolean]>([
    [undefined, true],
    ['full', false],
    ['partial-view', false],
    ['partial-edit', false],
  ])('%s', async (as, canDelete) => {
    const { v } = await home(as);
    expect(shown(v)).toEqual(canDelete ? OWN : OWN.slice(0, 4));
  });

  it('without a household', () => {
    expect(shown(null)).toEqual(['appearance', 'account', 'about']);
  });
});

it('names what was changed in the settings', async () => {
  const { v } = await home();
  const text = settings.activity?.['vault.settings'];
  const event = { id: '1', t: '', by: v.me, type: 'vault.settings' } as ActivityEvent;
  expect(text?.({ ...event, data: { keys: ['name'] } }, v)).toBe(
    'changed the name of the household',
  );
  expect(text?.({ ...event, data: { keys: ['other'] } }, v)).toContain('settings');
  expect(text?.(event, v)).toContain('settings');
});

it('exports chats, views and preferences, but never a key', async () => {
  const { app } = await home();
  const edit = (name: string, key: string, value: string) =>
    app.private.doc(name).edit((e) => e.set([key], value));
  await edit('chat-1.json', 'title', 'When does the lease end?');
  await edit('ai.json', 'key', 'secret-key');
  await app.private.log('views.jsonl').append({
    id: '1',
    t: '2027-01-01T00:00:00.000Z',
    by: 'me',
    type: 'view',
  });
  await w.clock.advance(60_000);
  const { files, exportedAt } = await exportPrivate(app);
  expect(Date.parse(exportedAt)).toBe(w.clock.now());
  expect(Object.keys(files)).toEqual(['chat-1.json', 'prefs.json', 'views.jsonl']);
  expect(files['views.jsonl']).toMatchObject([{ type: 'view' }]);
  const text = JSON.stringify(files);
  expect(text).toContain('When does the lease end?');
  expect(text).toContain('Rivers household');
  expect(text).not.toContain('secret-key');
});
