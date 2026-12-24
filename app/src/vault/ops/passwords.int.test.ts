import type { PageType } from '@deedbox/registry';
import { expect, it, vi } from 'vitest';
import { world } from '../../../test/world.ts';
import { createVault } from '../open.ts';
import { moveFile, renameFile, trashFile, uploadTo } from './files.ts';
import { createPage, editPage, trashPage } from './pages.ts';

// The category has no types yet.
vi.mock('@deedbox/registry', async (load) => {
  const real = await load<typeof import('@deedbox/registry')>();
  const login = { ...real.pageType('family.pet'), id: 'passwords.login' } as PageType;
  return { ...real, pageType: (id: string) => (id === login.id ? login : real.pageType(id)) };
});

const SECRET = 'Bank of Secrets';

it('activity tells what happened in Passwords, but not where', async () => {
  const w = world();
  const ann = w.person('ann');
  const ref = await createVault(await w.app(ann), { name: 'Home' });
  const v = await w.open(ann, ref);
  await w.clock.advance(3 * 60_000);

  const type = 'passwords.login';
  const pageId = await createPage(v, { type, title: SECRET });
  const other = await createPage(v, { type, title: `${SECRET} 2` });
  const scan = new File(['x'], `${SECRET}.pdf`);
  const id = await uploadTo(v, { to: 'page', pageId }, scan, { source: 'upload' });
  await editPage(v, pageId, (e) => e.title(`${SECRET} 3`));
  await renameFile(v, id, `${SECRET} 4.pdf`);
  await moveFile(v, id, { to: 'page', pageId: other });
  await trashFile(v, id);
  await trashPage(v, pageId);
  await w.clock.advance(0);
  const logged = await v.app.cache.events(v.id);
  expect(logged.map((event) => event.type)).toEqual([
    'page.create',
    'page.create',
    'file.upload',
    'page.update',
    'file.rename',
    'file.move',
    'file.trash',
    'page.trash',
  ]);
  expect(JSON.stringify(logged)).not.toContain(SECRET);

  await w.clock.advance(60_000);
  const stored = w.file(`Home/_system/activity/${ann.permissionId}.jsonl`);
  const text = new TextDecoder().decode(stored?.content);
  expect(text).toContain('page.trash');
  expect(text).not.toContain(SECRET);
});
