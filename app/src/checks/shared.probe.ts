import type { App } from '../app.ts';
import { isMissing } from '../sync/converge.ts';
import type { Probe, ProbeContext, ProbeResult } from './probe.ts';
import { t } from './strings.ts';

/** Google's Picker takes this many IDs at once, as far as anybody has written down. */
const ITEMS = 100;
const FOLDERS = 2;
const TAG = { key: 'deedbox.check', value: 'shared' };
const PAUSE = 5000;
const TRIES = 3;

interface SharedList {
  /** Folders first. */
  items: string[];
  /** Not in `items`, so that the changes feed has a grant of its own to report. */
  late: string;
}

const share: Probe = {
  id: 'share',
  decision: '0002',
  title: () => t('shareTitle'),
  about: () => t('shareAbout'),
  needs: { input: () => t('otherAddress') },
  questions: [{ id: 'passed', text: () => t('sharePassed') }],
  async run({ app: { drive }, folder, input }) {
    const parent = await folder();
    const [top = '', listId = '', late = '', ...items] = await drive.ids(ITEMS + 3);
    await drive.createFolder({ id: top, name: 'For the other person', parents: [parent] });
    const parents = [top];
    await Promise.all([
      ...items.map((id, i) =>
        i < FOLDERS
          ? drive.createFolder({ id, name: `Folder ${i + 1}`, parents })
          : drive.createText({ id, name: `Sample ${i + 1}.txt`, parents }, `Sample ${i + 1}`),
      ),
      drive.createText({ id: late, name: 'Late.txt', parents }, 'Late'),
      drive.createText(
        {
          id: listId,
          name: 'Start here.json',
          parents,
          mimeType: 'application/json',
          appProperties: { [TAG.key]: TAG.value },
        },
        JSON.stringify({ items, late } satisfies SharedList),
      ),
    ]);
    const permission = { type: 'user', role: 'reader', emailAddress: input } as const;
    await drive.permissions.create(top, { ...permission, notify: false });
    return {
      outcome: 'waiting',
      detail: t('shareReady'),
      data: { items: items.length },
      link: `#/checks?shared=${listId}`,
    };
  },
};

async function canOpen({ drive }: App, id: string): Promise<boolean> {
  try {
    await drive.get(id);
    return true;
  } catch (error) {
    if (isMissing(error)) return false;
    throw error;
  }
}

/** The list that came with the link, after asking for access to it, or why there is none. */
async function openList({ app, shared }: ProbeContext): Promise<SharedList | ProbeResult> {
  if (!(await canOpen(app, shared))) {
    const picked = await app.picker.pick({ kind: 'grant', fileIds: [shared] });
    if (picked.length === 0) return { outcome: 'failed', detail: t('nothingPicked') };
    if (!(await canOpen(app, shared))) return { outcome: 'refused', detail: t('grantMissing') };
  }
  if ((await app.drive.get(shared)).ownedByMe) return { outcome: 'failed', detail: t('ownLink') };
  return JSON.parse(await (await app.drive.content(shared)).text()) as SharedList;
}

const picker: Probe = {
  id: 'picker',
  decision: '0002',
  title: () => t('pickerTitle'),
  about: () => t('pickerAbout'),
  needs: { shared: true },
  async run(c) {
    const list = await openList(c);
    if ('outcome' in list) return list;
    const { app } = c;
    const reach = async () => {
      const open = await Promise.all(list.items.map((id) => canOpen(app, id)));
      return {
        all: open.filter(Boolean).length,
        folders: open.slice(0, FOLDERS).filter(Boolean).length,
      };
    };
    const before = await reach();
    const picked = await app.picker.pick({ kind: 'grant', fileIds: list.items });
    if (picked.length === 0) return { outcome: 'failed', detail: t('nothingPicked') };
    const after = await reach();
    const n = list.items.length;
    return {
      outcome: after.all === n ? 'confirmed' : 'refused',
      detail: t('pickerResult', {
        before: before.all,
        after: after.all,
        n,
        folders: after.folders,
      }),
      data: { offered: n, picked: picked.length, before, after },
    };
  },
};

const tags: Probe = {
  id: 'tags',
  decision: '0013',
  title: () => t('tagsTitle'),
  about: () => t('tagsAbout'),
  needs: { shared: true },
  async run(c) {
    const list = await openList(c);
    if ('outcome' in list) return list;
    const { drive } = c.app;
    const { appProperties } = await drive.get(c.shared);
    const read = appProperties?.[TAG.key] === TAG.value;
    let found = false;
    const query = `appProperties has { key='${TAG.key}' and value='${TAG.value}' }`;
    for await (const { id } of drive.list(query)) found ||= id === c.shared;
    return {
      outcome: read && found ? 'confirmed' : 'refused',
      detail: !read ? t('tagsHidden') : found ? t('tagsSeen') : t('tagsNotListed'),
      data: { read, found },
    };
  },
};

const changes: Probe = {
  id: 'changes',
  decision: '0013',
  title: () => t('changesTitle'),
  about: () => t('changesAbout'),
  needs: { shared: true },
  async run(c) {
    const list = await openList(c);
    if ('outcome' in list) return list;
    const { app, signal } = c;
    const start = await app.drive.startPageToken();
    const picked = await app.picker.pick({ kind: 'grant', fileIds: [list.late] });
    if (picked.length === 0) return { outcome: 'failed', detail: t('nothingPicked') };
    let entries = 0;
    let isListed = false;
    for (let tries = 1; tries <= TRIES && !isListed; tries++) {
      if (tries > 1) await app.clock.sleep(PAUSE, signal);
      entries = 0;
      let next: string | undefined = start;
      while (next !== undefined) {
        const page = await app.drive.changes(next);
        entries += page.changes.length;
        isListed ||= page.changes.some(({ fileId }) => fileId === list.late);
        next = page.next;
      }
    }
    return {
      outcome: isListed ? 'confirmed' : 'refused',
      detail: isListed ? t('changesSeen') : t('changesMissing'),
      data: { entries, isListed },
    };
  },
};

export default [share, picker, tags, changes];
