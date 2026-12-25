import { beforeEach, describe, expect, it, vi } from 'vitest';
import { seedVault } from '../../test/seed.ts';
import type { SeedRole, VaultSpec } from '../../test/seed.ts';
import { world } from '../../test/world.ts';
import type { World } from '../../test/world.ts';
import { openDbx } from '../core/dbx.ts';
import { settle, testClock } from '../core/testing.ts';
import { GoogleError } from '../google/http.ts';
import type { ActivityEvent, LinksDoc } from '../vault/formats.ts';
import type { OpenVault } from '../vault/open.ts';
import { createLink, endLink, expireLinks, linksOf } from './links.ts';
import type { MadeLink, NewLink } from './links.ts';
import { missingGrants, reconcileManifests } from './manifests.ts';
import { provide } from './members.ts';

const LINKS = 'Moss household/_system/links';
const MINUTE = 60_000;
const DAY = 86_400_000;
const spec: VaultSpec = {
  name: 'Moss household',
  pages: [
    {
      type: 'legal.will',
      title: 'Last will',
      id: 'will',
      files: [{ name: 'Will.pdf', content: 'I leave everything', docType: 'legal.will' }],
    },
    { type: 'passwords.code', title: 'Safe', id: 'safe', files: [{ name: 'Codes 4711.pdf' }] },
  ],
};

async function setup(o: { workspace?: boolean; as?: SeedRole } = {}) {
  const { as, ...user } = o;
  const w = world();
  const ann = w.person('ann', user);
  const ref = await seedVault(w.google, ann, spec, as ? { as } : {});
  const v = await w.open(ann, ref);
  return { w, ann, ref, v };
}

const idOf = (v: OpenVault, name: string) =>
  [...v.model.files.peek().values()].find(({ item }) => item.name === name)?.id ?? '';

const make = (v: OpenVault, o: Partial<NewLink> = {}) =>
  createLink(v, {
    fileId: idOf(v, 'Will.pdf'),
    recipient: null,
    lasts: 'day',
    locked: false,
    message: (expiresAt) => `Until ${expiresAt}`,
    ...o,
  });

/** A token of Google lasts an hour. */
async function advance(w: World, v: OpenVault, ms: number): Promise<void> {
  await w.clock.advance(ms);
  await v.app.auth.renew();
}

const expire = (v: OpenVault) => expireLinks(v, new AbortController().signal);

/** Lets the time pass that the work waits for, also when it starts to wait late. */
async function finished(w: World, work: Promise<void>): Promise<void> {
  const state = { isDone: false };
  const watched = work.finally(() => (state.isDone = true));
  while (!state.isDone) await w.clock.advance(MINUTE);
  await watched;
}

/** What somebody without an account gets from the page of Google Drive. */
async function visit(w: World, url: string): Promise<number> {
  return (await w.google.handle(new Request(url))).status;
}

const statusOf = (w: World, id: string) =>
  w.json<LinksDoc>('Moss household/_system/links.json').links[id]?.v?.status;

const filesOf = (w: World) =>
  [...w.google.files.values()].filter(({ space }) => space === 'drive').map(({ id }) => id);

const named = (w: World, name: string) =>
  [...w.google.files.values()].find((file) => file.name === name)?.id ?? '';

const writes = (w: World, from: number) =>
  w.google.requests
    .slice(from)
    .filter(({ method }) => method !== 'GET')
    .map(({ method, url }) => `${method} ${new URL(url).pathname}`);

async function events(v: OpenVault, w: World): Promise<ActivityEvent[]> {
  await settle();
  await w.clock.advance(11_000);
  await settle();
  const file = w.file(`Moss household/_system/activity/${v.me}.jsonl`);
  const lines = new TextDecoder().decode(file?.content).split('\n').filter(Boolean);
  return lines.map((line) => JSON.parse(line) as ActivityEvent);
}

beforeEach(() => {
  vi.spyOn(console, 'warn').mockImplementation(() => {});
});

describe('a new link', () => {
  it('is a permission on a copy in a folder of its own', async () => {
    const { w, v } = await setup();
    const { emailFailed, id, link, passphrase } = await make(v);
    expect({ emailFailed, passphrase }).toEqual({ emailFailed: false, passphrase: null });
    expect(link).toMatchObject({
      sourceFileId: idOf(v, 'Will.pdf'),
      name: 'Will.pdf',
      recipient: null,
      createdBy: v.me,
      enforcedBy: 'app',
      status: 'active',
      expiresAt: new Date(Date.parse(link.createdAt) + DAY).toISOString(),
    });
    expect(w.tree(LINKS)).toEqual([LINKS, `${LINKS}/${id}`, `${LINKS}/${id}/Will.pdf`]);
    expect(w.file(`${LINKS}/${id}/Will.pdf`)?.id).toBe(link.copyFileId);
    expect(await visit(w, link.url)).toBe(200);
    const original = w.file('Moss household/Legal/Last will/Will.pdf');
    expect(await visit(w, `https://drive.google.com/file/d/${original?.id}/view`)).toBe(403);
    expect(statusOf(w, id)).toBe('active');
    const said = (await events(v, w)).find(({ type }) => type === 'link.create');
    expect(said).toMatchObject({
      file: original?.id,
      page: 'will',
      data: { link: id },
    });
  });

  it('gives the copy no tag of the original', async () => {
    const { v } = await setup();
    const { id, link } = await make(v);
    expect(v.model.item(link.copyFileId)?.appProperties).toEqual({
      'vf.kind': 'linkcopy',
      'vf.vault': v.id,
      'vf.id': id,
    });
    expect([...v.model.files.peek().keys()]).not.toContain(link.copyFileId);
  });

  it('lets Google tell a person and end their access where it can', async () => {
    const { w, v } = await setup({ workspace: true });
    const bob = w.person('bob');
    const { link } = await make(v, { recipient: bob.email, lasts: 'hour' });
    expect(link).toMatchObject({ enforcedBy: 'drive', permissionId: bob.permissionId });
    expect(w.google.outbox).toEqual([
      { to: bob.email, fileId: link.copyFileId, message: `Until ${link.expiresAt}` },
    ]);
    expect(await visit(w, link.url)).toBe(403);
    const url = `https://www.googleapis.com/drive/v3/files/${link.copyFileId}`;
    const read = async () => (await w.google.fetchFor(bob, ['drive'])(url)).status;
    expect(await read()).toBe(200);
    await w.clock.advance(61 * MINUTE);
    expect(await read()).toBe(404);
  });

  it('is ended by Deedbox on a free account', async () => {
    const { w, v } = await setup();
    const { link } = await make(v, { recipient: w.person('bob').email });
    expect(link.enforcedBy).toBe('app');
  });

  it('says when Google could not send the email', async () => {
    const { v } = await setup();
    const made = await make(v, { recipient: 'bob@old.invalid' });
    expect(made.emailFailed).toBe(true);
    expect(made.link.status).toBe('active');
  });

  it('with a passphrase shares only the locked file', async () => {
    const { w, v } = await setup();
    const steps: string[] = [];
    const more = { fileId: idOf(v, 'Will.pdf'), message: () => '' } as const;
    const made = await createLink(
      v,
      { ...more, recipient: null, lasts: 'week', locked: true },
      (step) => steps.push(step),
    );
    const { id, link, passphrase } = made;
    expect([...new Set(steps)]).toEqual(['copy', 'lock', 'upload', 'share']);
    const copy = w.file(`${LINKS}/${id}/Deedbox share ${id}.dbx`);
    expect(copy?.id).toBe(link.copyFileId);
    const sealed = new Uint8Array(copy?.content ?? []);
    const opened = await openDbx(new Blob([sealed]), passphrase ?? '');
    expect(opened).toMatchObject({ name: 'Will.pdf', type: 'application/pdf' });
    expect(new TextDecoder().decode(opened.bytes)).toBe('I leave everything');
    const everything = [...w.google.files.values()].map(({ content }) =>
      new TextDecoder().decode(content),
    );
    expect(everything.some((text) => text.includes(passphrase ?? ''))).toBe(false);
  });
});

describe('a link that is refused', () => {
  it.each(['ann@example.com', 'OWNER@example.com'])(
    'for somebody who has access already: %s',
    async (recipient) => {
      const { w, v } = await setup({ as: 'full' });
      await expect(make(v, { recipient })).rejects.toMatchObject({ problem: 'has-access' });
      expect(w.tree(LINKS)).toEqual([LINKS]);
    },
  );

  it('for a member who sees the record only', async () => {
    const { v, w } = await setup();
    const cleo = w.person('cleo');
    const folder = v.model.pages.peek().get('will')?.folderId ?? '';
    await w.share(v.app, folder, 'reader', cleo);
    await expect(make(v, { recipient: cleo.email })).rejects.toMatchObject({
      problem: 'has-access',
    });
  });

  it('for a partial member, who has no list of links', async () => {
    const { v } = await setup({ as: 'partial-edit' });
    await expect(make(v)).rejects.toMatchObject({ kind: 'no-access' });
  });

  it('for a document of Passwords without a passphrase', async () => {
    const { v, w } = await setup();
    const fileId = idOf(v, 'Codes 4711.pdf');
    await expect(make(v, { fileId })).rejects.toMatchObject({ problem: 'needs-passphrase' });
    const { link } = await make(v, { fileId, locked: true });
    expect(link).toMatchObject({ name: '', passphrase: true });
    expect(JSON.stringify(w.json('Moss household/_system/links.json'))).not.toContain('4711');
  });

  it('for a passphrase on what is too large', async () => {
    const { v } = await setup();
    const file = v.model.files.peek().get(idOf(v, 'Will.pdf'));
    if (file) file.item.size = String(50 * 1024 ** 2 + 1);
    await expect(make(v, { locked: true })).rejects.toMatchObject({ problem: 'cannot-lock' });
  });

  it('by the rules of an organisation, and leaves nothing', async () => {
    const { v, w } = await setup();
    const error = { code: 400, errors: [{ reason: 'invalidSharingRequest' }], message: 'policy' };
    w.google.fail(
      ({ method, url }) => method === 'POST' && url.includes('/permissions'),
      Response.json({ error }, { status: 400 }),
    );
    await expect(make(v)).rejects.toMatchObject({ reason: 'invalidSharingRequest' });
    expect(w.tree(LINKS)).toEqual([LINKS]);
    expect(linksOf(v).map(([, { status }]) => status)).toEqual(['ended']);
  });
});

describe('ending a link', () => {
  it('takes the permission away before the copy', async () => {
    const { w, v } = await setup();
    const { id, link } = await make(v);
    const from = w.google.requests.length;
    await endLink(v, id);
    const file = `/drive/v3/files/${link.copyFileId}`;
    const order = writes(w, from).filter((line) => line.includes(link.copyFileId));
    expect(order).toEqual([`DELETE ${file}/permissions/${link.permissionId}`, `DELETE ${file}`]);
    expect(await visit(w, link.url)).toBe(404);
    expect(w.tree(LINKS)).toEqual([LINKS]);
    await v.docs.flush();
    expect(statusOf(w, id)).toBe('ended');
    expect(w.file('Moss household/Legal/Last will/Will.pdf')).toBeDefined();
    const said = (await events(v, w)).filter(({ type }) => type === 'link.end');
    expect(said).toMatchObject([{ page: 'will', data: { link: id } }]);
  });

  it('has nothing left to do the second time', async () => {
    const { w, v } = await setup();
    const { id } = await make(v);
    await endLink(v, id);
    const from = w.google.requests.length;
    await endLink(v, id);
    await endLink(v, 'unknown');
    expect(writes(w, from)).toEqual([]);
  });

  it('also takes away what somebody has given on the copy in Google Drive', async () => {
    const { w, v } = await setup();
    const { id, link } = await make(v);
    const cleo = { type: 'user', role: 'reader', emailAddress: 'cleo@example.com' } as const;
    w.person('cleo');
    await v.app.drive.permissions.create(link.copyFileId, cleo);
    const from = w.google.requests.length;
    await endLink(v, id);
    expect(writes(w, from).filter((line) => line.includes('/permissions/'))).toHaveLength(2);
  });

  it.each([true, false])(
    'goes on after an interruption at any request, answered: %s',
    { timeout: 60_000 },
    async (answered) => {
      for (let n = 1; n <= 7; n += 1) {
        const { w, ann, ref, v } = await setup();
        const { id, link } = await make(v);
        await v.docs.flush();
        const dying = w.dying(n, answered);
        const other = await w
          .open(ann, ref, {
            before: (r) => (dying.state.armed ? dying.before?.(r) : undefined),
            after: (r) => (dying.state.armed ? dying.after?.(r) : undefined),
          })
          .catch(() => null);
        if (other) await endLink(other, id).catch(() => {});
        await endLink(v, id);
        expect(await visit(w, link.url)).toBe(404);
        await v.docs.flush();
        expect(statusOf(w, id)).toBe('ended');
      }
    },
  );

  it('by another member stops the access, and the app of the owner deletes the copy', async () => {
    const { w, ann, ref, v } = await setup({ as: 'full' });
    const { id, link } = await make(v);
    const olive = w.google.user('owner@example.com');
    w.google.grant(olive, filesOf(w));
    const owner = await w.open(olive, { ...ref, role: 'owner' });
    await endLink(owner, id);
    await owner.docs.flush();
    expect(await visit(w, link.url)).toBe(403);
    expect(statusOf(w, id)).toBe('pendingDelete');
    expect(w.google.files.has(link.copyFileId)).toBe(true);

    // It is not theirs to delete, and they do not try each time.
    const from = w.google.requests.length;
    await expire(owner);
    expect(writes(w, from)).toEqual([]);

    const again = await w.open(ann, ref);
    await expire(again);
    await again.docs.flush();
    expect(w.google.files.has(link.copyFileId)).toBe(false);
    expect(statusOf(w, id)).toBe('ended');
  });

  it('waits for the access to the copy that another member is asked to give', async () => {
    const { w, ref, v } = await setup({ as: 'full' });
    const olive = w.google.user('owner@example.com');
    const before = filesOf(w);
    const { id, link } = await make(v);
    await provide(v, v.me);
    await reconcileManifests(v);
    await v.docs.flush();
    w.google.grant(olive, [...before, named(w, `${v.me}.json`)]);
    const owner = await w.open(olive, { ...ref, role: 'owner' });
    expect(missingGrants(owner).peek()).toContain(link.copyFileId);
    w.google.grant(olive, missingGrants(owner).peek());
    await owner.feed.ingest(missingGrants(owner).peek());
    await endLink(owner, id);
    expect(await visit(w, link.url)).toBe(403);
  });

  it('works for somebody who was given the copy without the folder it is in', async () => {
    const { w, ref, v } = await setup({ as: 'full' });
    const olive = w.google.user('owner@example.com');
    const before = filesOf(w);
    const { id, link } = await make(v);
    w.google.grant(olive, [...before, link.copyFileId]);
    const owner = await w.open(olive, { ...ref, role: 'owner' });
    await endLink(owner, id);
    expect(await visit(w, link.url)).toBe(403);
  });

  it('is refused while the copy is out of reach, because the link would go on working', async () => {
    const { w, ref, v } = await setup({ as: 'full' });
    const olive = w.google.user('owner@example.com');
    const before = filesOf(w);
    const { id, link } = await make(v, { lasts: 'hour' });
    w.google.grant(olive, before);
    const owner = await w.open(olive, { ...ref, role: 'owner' });
    await expect(endLink(owner, id)).rejects.toMatchObject({ kind: 'no-access' });
    await advance(w, owner, 2 * 60 * MINUTE);
    await expire(owner);
    await owner.docs.flush();
    expect(statusOf(w, id)).toBe('active');
    expect(await visit(w, link.url)).toBe(200);
  });

  it.each([false, true])('works for a new member, begun before: %s', async (isBegun) => {
    const { w, v } = await setup();
    const bob = w.person('bob');
    const { id, link } = await make(v, { recipient: bob.email });
    await w.share(v.app, v.id, 'writer', bob);
    // Only the access as a member is left then, which nobody can take away here.
    if (isBegun) await v.app.drive.permissions.delete(link.copyFileId, link.permissionId);
    await endLink(v, id);
    expect(linksOf(v)[0]?.[1].status).toBe('ended');
    expect(w.tree(LINKS)).toEqual([LINKS]);
  });

  it('puts the copy into the trash of a shared drive that somebody else manages', async () => {
    const { w, v } = await setup();
    const { id, link } = await make(v);
    const get = vi.spyOn(v.app.drive, 'get').mockImplementation(async (fileId) => {
      const item = v.model.item(fileId);
      if (!item) throw new Error(`unexpected ${fileId}`);
      return { ...item, capabilities: { ...item.capabilities, canDelete: false } };
    });
    const from = w.google.requests.length;
    await endLink(v, id).finally(() => get.mockRestore());
    expect(
      writes(w, from).some((line) => line === `DELETE /drive/v3/files/${link.copyFileId}`),
    ).toBe(false);
    expect(w.google.files.get(link.copyFileId)?.trashed).toBe(true);
    expect(await visit(w, link.url)).not.toBe(200);
  });
});

describe('the job', () => {
  it.each([true, false])('ends what is over, with a date of Google: %s', async (workspace) => {
    const { w, v } = await setup({ workspace });
    const recipient = w.person('bob').email;
    const over = await make(v, { recipient, lasts: 'hour' });
    const open = await make(v, { lasts: 'hour' });
    const later = await make(v, { lasts: 'week' });
    expect(over.link.enforcedBy).toBe(workspace ? 'drive' : 'app');
    await expire(v);
    expect(await visit(w, open.link.url)).toBe(200);

    await advance(w, v, 60 * MINUTE);
    // Nobody but Deedbox ends a link that anyone can open.
    expect(await visit(w, open.link.url)).toBe(200);
    await expire(v);
    await v.docs.flush();
    expect([over, open, later].map(({ id }) => statusOf(w, id))).toEqual([
      'ended',
      'ended',
      'active',
    ]);
    expect(await visit(w, open.link.url)).toBe(404);
    expect(await visit(w, later.link.url)).toBe(200);
    const said = (await events(v, w)).filter(({ type }) => type === 'link.end');
    expect(said.map(({ data }) => data)).toEqual([
      { link: open.id, expired: true },
      { link: over.id, expired: true },
    ]);
  });

  it('writes nothing when nothing is over', async () => {
    const { w, v } = await setup();
    await make(v);
    const from = w.google.requests.length;
    await expire(v);
    expect(writes(w, from)).toEqual([]);
  });

  it('tries every link and reports what failed', async () => {
    const { w, v } = await setup();
    const first = await make(v, { lasts: 'hour' });
    const second = await make(v, { lasts: 'hour' });
    await advance(w, v, 61 * MINUTE);
    w.google.fail(({ url }) => url.includes(second.link.copyFileId), 'network');
    await expect(expire(v)).rejects.toMatchObject({ kind: 'offline' });
    expect(await visit(w, first.link.url)).toBe(404);
    await expire(v);
    expect(await visit(w, second.link.url)).toBe(404);
  });
});

describe('what another device or Google does in between', () => {
  const isRemoval = (r: Request) => r.method === 'DELETE' && r.url.includes('/permissions/');

  it('keeps a link active whose permission could not be taken away', async () => {
    const { w, v } = await setup();
    const { id, link } = await make(v);
    w.google.fail(isRemoval, new Response('{}', { status: 500 }), 20);
    const work = endLink(v, id).catch((error: unknown) => error);
    await w.clock.advance(5 * MINUTE);
    expect(await work).toBeInstanceOf(GoogleError);
    await v.docs.flush();
    expect(statusOf(w, id)).toBe('active');
    expect(await visit(w, link.url)).toBe(200);
  });

  it('gives nobody access to a link that another device has ended while it was made', async () => {
    const { w, ann, ref } = await setup();
    const other = await w.open(ann, ref);
    const ended: string[] = [];
    const v = await w.open(ann, ref, {
      async before(r) {
        if (r.method !== 'POST' || !r.url.includes('/permissions') || ended.length > 0) return;
        ended.push(r.url);
        await other.feed.ingest(other.model.items('links').map(({ id }) => id));
        const [[id, link] = ['']] = linksOf(other);
        const [doc] = other.model.items('links');
        await other.docs.edit({ fileId: doc?.id ?? '' }, (e) =>
          e.set(['links', id], { ...link, status: 'ended' }),
        );
        await other.docs.flush();
      },
    });
    await expect(make(v)).rejects.toMatchObject({ kind: 'offline' });
    const copyId = ended[0]?.split('/files/')[1]?.split('/')[0] ?? '';
    expect(await visit(w, `https://drive.google.com/file/d/${copyId}/view`)).not.toBe(200);
    expect(Object.values(w.json<LinksDoc>(`${LINKS}.json`).links)[0]?.v?.status).toBe('ended');
  });

  /** A link whose creation waits at a request until it is let go on. */
  async function held(at: (r: Request) => boolean) {
    const { w, ann, ref } = await setup();
    let goOn = () => {};
    const gate = new Promise<void>((resolve) => (goOn = resolve));
    let making: Promise<MadeLink> | undefined;
    await new Promise<void>((reached) => {
      const before = async (r: Request) => {
        if (making === undefined || !at(r)) return;
        reached();
        await gate;
      };
      void w.open(ann, ref, { before }).then((v) => (making = make(v)));
    });
    const other = await w.open(ann, ref);
    return { w, other, finish: () => (goOn(), making) };
  }

  it('leaves what a link has made so far', async () => {
    const { w, other, finish } = await held((r) => r.url.includes('/copy'));
    expect(other.model.items('linkcopy')).toHaveLength(1);
    await expire(other);
    const made = await finish();
    expect(await visit(w, made?.link.url ?? '')).toBe(200);
  });

  it('leaves a link that was finished since this device last looked', async () => {
    const { w, other, finish } = await held(
      (r) => r.method === 'POST' && r.url.includes('/permissions'),
    );
    const made = await finish();
    await w.clock.advance(20 * MINUTE);
    expect(linksOf(other)[0]?.[1].status).toBe('pendingDelete');
    await expire(other);
    expect(await visit(w, made?.link.url ?? '')).toBe(200);
  });
});

describe('an interrupted creation', () => {
  /** The tab goes at the nth request. What the next one finds is on Drive. */
  it.each([
    [false, true],
    [true, false],
    [true, true],
  ])(
    'leaves no copy that anybody can open, answered: %s, locked: %s',
    async (answered, locked) => {
      const run = { n: 0, isWhole: false };
      while (!run.isWhole) {
        run.n += 1;
        const w = world();
        const ann = w.person('ann');
        const ref = await seedVault(w.google, ann, spec);
        const { state, ...dying } = w.dying(run.n, answered);
        state.armed = false;
        const clock = testClock(w.clock.now());
        const v = await w.open(ann, ref, { ...dying, clock });
        state.armed = true;
        void make(v, { locked }).then(
          () => (run.isWhole = !state.dead),
          () => {},
        );
        while (!state.dead && !run.isWhole) await settle(1);
        v.feed.stop();
        if (run.isWhole) break;
        // It gives up, and with that a place among the uploads of this process.
        if (locked) await clock.advance(5 * MINUTE);

        const next = await w.open(ann, ref);
        await finished(w, expire(next));
        // Unless it was on the list as a finished link by then, which ends on its day.
        const known = linksOf(next).flatMap(([, { copyFileId, status }]) =>
          status === 'active' ? [copyFileId] : [],
        );
        const copies = [...w.google.files.values()].filter(({ parents }) => {
          const folder = w.google.files.get(parents[0] ?? '');
          return w.google.files.get(folder?.parents[0] ?? '')?.name === 'links';
        });
        const answers = await Promise.all(
          copies.map(({ id }) => visit(w, `https://drive.google.com/file/d/${id}/view`)),
        );
        const open = copies.filter(({ id }, i) => answers[i] === 200 && !known.includes(id));
        expect(open, `request ${run.n}`).toEqual([]);
        // What was never listed is deleted a day later.
        await w.clock.advance(2 * DAY);
        await expire(await w.open(ann, ref));
        expect(w.tree(LINKS), `request ${run.n}`).toEqual([LINKS]);
      }
      expect(run.n).toBeGreaterThan(8);
    },
    120_000,
  );

  it('is left alone while it may still go on elsewhere', async () => {
    const { w, ann, ref, v } = await setup();
    const { id, link } = await make(v);
    // As another device sees it between the entry and the permission.
    const [doc] = v.model.items('links');
    const other = await w.open(ann, ref);
    const begun = { ...link, permissionId: '', status: 'pendingDelete' } as const;
    await other.docs.edit({ fileId: doc?.id ?? '' }, (e) => e.set(['links', id], begun));
    await other.docs.flush();
    const running = expire(other);
    await w.clock.advance(5 * MINUTE);
    expect(await visit(w, link.url)).toBe(200);
    await finished(w, running);
    expect(await visit(w, link.url)).toBe(404);
  });
});
