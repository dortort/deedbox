import { describe, expect, it, vi } from 'vitest';
import { createFile, createFolder, getFile, putText, share, unshare } from './contract/client.ts';
import { page } from './test/browser.ts';
import { sharedDrive, world, type Someone } from './test/world.ts';

const GSI = 'https://accounts.google.com/gsi/client';
const API = 'https://apis.google.com/js/api.js';
const FILE = 'https://www.googleapis.com/auth/drive.file';
const APPDATA = 'https://www.googleapis.com/auth/drive.appdata';

interface TokenResponse {
  access_token?: string;
  scope?: string;
  error?: string;
}

async function signIn(o: Parameters<typeof page>[1] = {}) {
  const w = world();
  const ann = w.person('ann@gmail.com');
  const bob = w.person('bob@gmail.com');
  const browser = page(w.google, o);
  const { google } = await browser.load(GSI);
  const callback = vi.fn<(r: TokenResponse) => void>();
  const errors = vi.fn<(e: { type: string }) => void>();
  const client = google.accounts.oauth2.initTokenClient({
    client_id: 'c',
    scope: `${FILE} ${APPDATA}`,
    callback,
    error_callback: errors,
  });
  const ask = (overrides: Record<string, unknown> = {}) => {
    client.requestAccessToken(overrides);
    return browser.popups.at(-1)?.url ?? '';
  };
  const allow = async (user: Someone, grant = [FILE, APPDATA], overrides = {}) => {
    const change = { user: user.id, decision: 'allow', grant };
    await browser.submit(ask(overrides), change);
    return callback.mock.lastCall![0];
  };
  return { w, ann, bob, browser, oauth2: google.accounts.oauth2, callback, errors, ask, allow };
}

describe('the token popup', () => {
  it('asks for an account, then for the scopes, then gives a token', async () => {
    const { w, ann, bob, browser, ask, callback } = await signIn();
    const url = ask();
    const chooser = await browser.visit(url);
    expect(chooser.html).toContain(ann.email);
    expect(chooser.html).toContain(bob.email);
    const consent = await browser.submit(url, { user: ann.id });
    expect(consent.html).toContain('drive.appdata');
    expect(callback).not.toHaveBeenCalled();
    await browser.submit(url, { user: ann.id, decision: 'allow', grant: [FILE, APPDATA] });
    const reply = callback.mock.lastCall![0];
    expect(reply).toMatchObject({ expires_in: 3599, scope: `${FILE} ${APPDATA}` });
    const headers = { authorization: `Bearer ${reply.access_token}` };
    const request = new Request('https://www.googleapis.com/drive/v3/files', { headers });
    expect((await w.google.handle(request)).status).toBe(200);
  });

  it('returns only what the person ticked, and an error when that is nothing', async () => {
    const { ann, allow, oauth2 } = await signIn();
    const some = await allow(ann, [FILE]);
    expect(some.scope).toBe(FILE);
    expect(oauth2.hasGrantedAllScopes(some, FILE, APPDATA)).toBe(false);
    expect(oauth2.hasGrantedAnyScope(some, FILE, APPDATA)).toBe(true);
    expect(await allow(ann, [], { prompt: 'consent' })).toMatchObject({ error: 'access_denied' });
  });

  it('answers access_denied when the person cancels', async () => {
    const { ann, browser, ask, callback } = await signIn();
    await browser.submit(ask(), { user: ann.id, decision: 'deny' });
    expect(callback.mock.lastCall![0].error).toBe('access_denied');
  });

  it('renews at once for the same account and scopes', async () => {
    const { ann, bob, browser, ask, allow, callback } = await signIn();
    const first = await allow(ann);
    await browser.visit(ask({ prompt: '', login_hint: ann.email }));
    const second = callback.mock.lastCall![0];
    expect(callback).toHaveBeenCalledTimes(2);
    expect(second.access_token).not.toBe(first.access_token);
    const wrong = await browser.visit(ask({ prompt: '', login_hint: bob.email }));
    expect(wrong.html).toContain('Choose an account');
    await browser.visit(ask({ prompt: 'none', login_hint: bob.email }));
    expect(callback.mock.lastCall![0].error).toBe('interaction_required');
  });

  it('adds scopes one step at a time', async () => {
    const { ann, allow } = await signIn();
    await allow(ann);
    const calendar = 'https://www.googleapis.com/auth/calendar.app.created';
    const more = await allow(ann, [calendar], { scope: calendar });
    expect(more.scope).toBe(`${FILE} ${APPDATA} ${calendar}`);
    const only = { scope: calendar, include_granted_scopes: false };
    expect((await allow(ann, [], only)).scope).toBe(calendar);
  });

  it('waits for an answer that takes long to arrive', async () => {
    const { ann, browser, allow, callback, errors } = await signIn({ lag: 1000 });
    expect((await allow(ann)).access_token).toBeDefined();
    expect(callback).toHaveBeenCalledOnce();
    expect(errors).not.toHaveBeenCalled();
    expect(browser.popups[0]!.closed).toBe(true);
  });

  it('reports a blocked and a closed popup', async () => {
    const blocked = await signIn({ popups: false });
    blocked.ask();
    expect(blocked.errors.mock.lastCall![0].type).toBe('popup_failed_to_open');
    const closed = await signIn();
    closed.ask();
    closed.browser.popups[0]!.closed = true;
    await vi.waitFor(() => expect(closed.errors).toHaveBeenCalled());
    expect(closed.errors.mock.lastCall![0].type).toBe('popup_closed');
  });
});

const revoke = async (o: { blocked?: string[] }) => {
  const { w, ann, allow, oauth2 } = await signIn(o);
  const token = (await allow(ann)).access_token!;
  const done = vi.fn<(r: { successful: boolean }) => void>();
  oauth2.revoke(token, done);
  await vi.waitFor(() => expect(done).toHaveBeenCalled());
  const headers = { authorization: `Bearer ${token}` };
  const request = new Request('https://www.googleapis.com/drive/v3/files', { headers });
  const { status } = await w.google.handle(request);
  return { successful: done.mock.lastCall![0].successful, status };
};

describe('google.accounts.oauth2.revoke', () => {
  it('ends the token', async () => {
    expect(await revoke({})).toMatchObject({ successful: true, status: 401 });
  });

  it('claims success when the request was blocked', async () => {
    const blocked = ['oauth2.googleapis.com'];
    expect(await revoke({ blocked })).toMatchObject({ successful: true, status: 200 });
  });
});

interface Picked {
  action: string;
  docs?: { id: string }[];
}

async function household() {
  const w = world();
  const ann = w.person('ann@gmail.com');
  const bob = w.person('bob@gmail.com');
  const root = (await createFolder(ann, 'Vault')).body.id as string;
  const file = (await putText(ann, { create: { name: 'a <b>', parents: [root] } }, 'the deed')).body
    .id as string;
  const secret = (await createFile(ann, { name: 'secret' })).body.id as string;
  await share(ann, root, { type: 'user', role: 'writer', emailAddress: bob.email });
  return { w, ann, bob, root, file, secret };
}

/** Opens a Picker for a person, and returns the page inside its frame. */
async function pick(
  w: ReturnType<typeof world>,
  who: Someone,
  o: { view: Record<string, unknown>; appId?: string; max?: number },
) {
  const browser = page(w.google);
  const loaded = await browser.load(API);
  await new Promise<void>((resolve) => {
    loaded.gapi.load('picker', () => resolve());
  });
  const api = loaded.google.picker;
  const view = new api.DocsView();
  for (const [setter, value] of Object.entries(o.view)) view[setter](value);
  const callback = vi.fn<(r: Picked) => void>();
  const builder = new api.PickerBuilder()
    .addView(view)
    .enableFeature(api.Feature.MULTISELECT_ENABLED)
    .setOAuthToken(w.google.token(who.user, ['drive.file']))
    .setAppId(o.appId ?? '123')
    .setCallback(callback);
  if (o.max) builder.setMaxItems(o.max);
  const shown = builder.build().setVisible(true);
  const url = browser.frame();
  const { html, response } = await browser.visit(url);
  return {
    shown,
    html,
    status: response.status,
    open: async (folder: string) => (await browser.submit(url, { folder })).html,
    select: async (...ids: string[]) => (await browser.submit(url, { pick: ids })).html,
    cancel: () => browser.submit(url, { cancel: '1' }),
    last: () => callback.mock.lastCall?.[0],
  };
}

describe('the Picker', () => {
  it('offers only files the person can open, and grants what they select', async () => {
    const { w, bob, root, file, secret } = await household();
    const view = {
      setFileIds: [root, file, secret].join(),
      setIncludeFolders: true,
      setSelectFolderEnabled: true,
    };
    const picker = await pick(w, bob, { view });
    expect(picker.last()).toEqual({ action: 'loaded' });
    expect(picker.html).toContain('Vault');
    expect(picker.html).toContain('a <b>');
    expect(picker.html).not.toContain('secret');
    expect((await getFile(bob, file)).status).toBe(404);
    await picker.select(root, file);
    expect(picker.last()).toMatchObject({
      action: 'picked',
      docs: [
        { id: root, type: 'folder' },
        { id: file, name: 'a <b>', parentId: root },
      ],
    });
    expect(picker.shown.isVisible()).toBe(false);
    expect((await getFile(bob, file)).status).toBe(200);
  });

  it('grants nothing without an app ID', async () => {
    const { w, bob, file } = await household();
    const picker = await pick(w, bob, { view: { setFileIds: file }, appId: '' });
    await picker.select(file);
    expect(picker.last()?.action).toBe('picked');
    expect((await getFile(bob, file)).status).toBe(404);
  });

  it('shows folders only when asked to', async () => {
    const { w, bob, root, file } = await household();
    const plain = await pick(w, bob, { view: { setFileIds: root } });
    expect(plain.html).toContain('No documents');
    const browse = await pick(w, bob, { view: { setIncludeFolders: true } });
    expect(browse.html).toContain('Open Vault');
    expect(browse.html).not.toContain(`value="${root}"`);
    expect(await browse.open(root)).toContain(`value="${file}"`);
    const inside = await pick(w, bob, { view: { setParent: root, setMimeTypes: 'image/png' } });
    expect(inside.html).toContain('No documents');
  });

  it('lists the shared drives of the person', async () => {
    const w = world();
    const olga = w.person('olga@example.com', { canCreateDrives: true });
    const drive = await sharedDrive(olga);
    const view = { setEnableDrives: true, setIncludeFolders: true, setSelectFolderEnabled: true };
    const picker = await pick(w, olga, { view });
    expect(picker.html).toContain('Household');
    await picker.select(drive);
    expect((await getFile(olga, drive)).status).toBe(200);
  });

  it('keeps to the limit, reports a cancel, and refuses too many file IDs', async () => {
    const { w, ann, file, secret } = await household();
    const picker = await pick(w, ann, { view: { setFileIds: `${file},${secret}` }, max: 1 });
    expect(await picker.select(file, secret)).toContain('Select at most 1');
    await picker.cancel();
    expect(picker.last()).toEqual({ action: 'cancel' });
    const many = Array.from({ length: 500 }, () => file).join();
    expect((await pick(w, ann, { view: { setFileIds: many } })).status).toBe(400);
  });
});

describe('drive.google.com', () => {
  it('shows a file to the people who have access and to nobody else', async () => {
    const { w, ann, bob, file, root } = await household();
    const url = `https://drive.google.com/file/d/${file}/view`;
    const browser = page(w.google);
    const outside = await browser.visit(url);
    expect(outside.response.status).toBe(403);
    expect(outside.html).toContain('You need access');

    const login = new URL('https://accounts.google.com/ServiceLogin');
    login.searchParams.set('continue', url);
    expect((await browser.visit(login)).html).toContain(bob.email);
    const inside = await browser.submit(login.href, { user: bob.id });
    expect(inside.html).toContain('a <b>');
    expect(inside.html).toContain(`Signed in as ${bob.email}`);
    const folder = await browser.visit(`https://drive.google.com/drive/folders/${root}`);
    expect(folder.html).toContain('a <b>');
    await unshare(ann, root, bob.id);
    expect((await browser.visit(url)).response.status).toBe(403);
    const missing = await browser.visit('https://drive.google.com/file/d/none/view');
    expect(missing.response.status).toBe(404);
  });

  it('offers the download of a public file without an account', async () => {
    const { w, ann, file } = await household();
    const { id } = (await share(ann, file, { type: 'anyone', role: 'reader' })).body;
    const browser = page(w.google);
    const { html } = await browser.visit(`https://drive.google.com/file/d/${file}/view`);
    const link = /href="([^"]*export=download)"/.exec(html)![1]!;
    const download = await browser.visit(new URL(link, 'https://drive.google.com'));
    expect(download.html).toBe('the deed');
    expect(download.response.headers.get('content-disposition')).toContain("UTF-8''a%20%3Cb%3E");
    await unshare(ann, file, id);
    expect((await browser.visit(new URL(link, 'https://drive.google.com'))).response.status).toBe(
      403,
    );
  });
});

describe('calendar.google.com', () => {
  it('shows the signed-in person what apps have put into their calendars', async () => {
    const w = world();
    const ann = w.person('ann@example.com');
    const browser = page(w.google);
    expect((await browser.visit('https://calendar.google.com/')).html).toContain('Sign in');

    const login = new URL('https://accounts.google.com/ServiceLogin');
    login.searchParams.set('continue', 'https://calendar.google.com/');
    const empty = await browser.submit(login.href, { user: ann.id });
    expect(empty.html).toContain('No other calendars.');

    const call = w.google.fetchFor(w.google.user('ann@example.com'), ['calendar.app.created']);
    const url = 'https://www.googleapis.com/calendar/v3/calendars';
    const headers = { 'content-type': 'application/json' };
    const post = async (to: string, json: object) => {
      const response = await call(to, { method: 'POST', headers, body: JSON.stringify(json) });
      return (await response.json()) as { id: string };
    };
    const { id } = await post(url, { summary: 'Reminders <1>' });
    const events = `${url}/${encodeURIComponent(id)}/events`;
    const dates = { start: { date: '2027-05-02' }, end: { date: '2027-05-03' } };
    await post(events, { summary: 'Later', ...dates });
    await post(events, {
      summary: 'Renew',
      description: 'One\nTwo',
      start: { date: '2027-05-01' },
      end: { date: '2027-05-02' },
      recurrence: ['RRULE:FREQ=YEARLY'],
      reminders: {
        useDefault: false,
        overrides: [10_080, 0].map((minutes) => ({ method: 'email', minutes })),
      },
    });
    const { html } = await browser.visit('https://calendar.google.com/');
    expect(html).toContain('<h2>Reminders <1></h2>');
    expect(html).toContain(
      '2027-05-01 · Repeats: yearly · Email 7 days before · Email on the day<p>One<br>Two',
    );
    expect(html.indexOf('Renew')).toBeLessThan(html.indexOf('Later'));
  });
});
