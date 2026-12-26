import { describe, expect, it } from 'vitest';
import {
  CALENDAR,
  DRIVE,
  createFile,
  getFile,
  putText,
  send,
  startResumable,
  updateFile,
} from './contract/client.ts';
import { DAY, world } from './test/world.ts';

const CHUNK = 256 * 1024;
const HOUR = 3_600_000;
const to = (part: string) => (r: Request) => r.url.includes(part);

describe('tokens', () => {
  it('end after an hour, by expireTokens and by revoke', async () => {
    const w = world();
    const ann = w.person('ann@gmail.com');
    const about = async (token: string) => {
      const headers = { authorization: `Bearer ${token}` };
      return send(ann, 'GET', `${DRIVE}/about`, { query: { fields: 'user' }, headers });
    };
    const first = w.google.token(ann.user, ['drive.file']);
    expect((await about(first)).status).toBe(200);
    w.advance(HOUR);
    expect(await about(first)).toMatchObject({ status: 401, reason: 'authError' });
    const second = w.google.token(ann.user, ['drive.file'], 7200);
    w.advance(HOUR);
    expect((await about(second)).status).toBe(200);
    w.google.expireTokens(ann.user);
    expect((await about(second)).status).toBe(401);
    const [third, fourth] = [1, 2].map(() => w.google.token(ann.user, ['drive.file']));
    const revoke = (token: string) =>
      w.google.handle(
        new Request('https://oauth2.googleapis.com/revoke', {
          method: 'POST',
          body: new URLSearchParams({ token }),
        }),
      );
    expect((await revoke(third!)).status).toBe(200);
    expect((await about(fourth!)).status).toBe(401);
    expect((await revoke(third!)).status).toBe(400);
  });

  it('need a scope that the method lists', async () => {
    const w = world();
    const ann = w.person('ann@gmail.com');
    const calendar = await send(ann, 'POST', `${CALENDAR}/calendars`, { json: { summary: 'x' } });
    expect(calendar.reason).toBe('insufficientPermissions');
    const files = { fetch: w.google.fetchFor(ann.user, ['calendar.app.created']) };
    expect((await send(files, 'GET', `${DRIVE}/files`)).status).toBe(403);
  });
});

describe('requests that Google does not know', () => {
  it.each([
    ['GET', '/drive/v3/files/x/nothing', 'is not a method'],
    ['GET', '/drive/v3/files?q2=x', 'no parameter "q2"'],
    ['GET', '/drive/v3/files?fields=files(idd)', 'FileList.files.idd'],
    ['GET', '/drive/v2/files', '/drive/v2/files'],
    ['DELETE', '/calendar/v3/users/me/calendarList', 'is not a method'],
  ])('throws for %s %s', async (method, path, message) => {
    const w = world();
    const google = w.person('ann@gmail.com');
    await expect(send(google.all, method, `https://www.googleapis.com${path}`)).rejects.toThrow(
      message,
    );
  });

  it('throws for a property that the body cannot have', async () => {
    const ann = world().person('ann@gmail.com');
    await expect(createFile(ann, { title: 'old name' })).rejects.toThrow('title');
  });
});

describe('faults', () => {
  it('answer the next requests instead of Google, then stop', async () => {
    const w = world();
    const ann = w.person('ann@gmail.com');
    const limited = Response.json(
      { error: { errors: [{ reason: 'rateLimitExceeded' }] } },
      { status: 429 },
    );
    w.google.fail(to('/files'), limited, 2);
    expect((await createFile(ann, { name: 'a' })).reason).toBe('rateLimitExceeded');
    expect((await createFile(ann, { name: 'a' })).status).toBe(429);
    expect((await createFile(ann, { name: 'a' })).status).toBe(200);
    w.google.fail(to('/files'), 'network');
    await expect(createFile(ann, { name: 'b' })).rejects.toThrow(new TypeError('Failed to fetch'));
    const names = [...w.google.files.values()].filter((f) => f.parents.length > 0);
    expect(names.map((f) => f.name)).toEqual(['a']);
    expect(w.google.requests).toHaveLength(4);
  });

  it('hold a request back, and an abort in that time leaves nothing behind', async () => {
    const w = world();
    const ann = w.person('ann@gmail.com');
    w.google.delay(to('/files'), 30);
    const before = performance.now();
    await createFile(ann, { name: 'slow' });
    expect(performance.now() - before).toBeGreaterThan(25);
    const stop = new AbortController();
    const body = JSON.stringify({ name: 'aborted' });
    const headers = { 'content-type': 'application/json' };
    const request = ann.fetch(`${DRIVE}/files`, {
      method: 'POST',
      body,
      headers,
      signal: stop.signal,
    });
    stop.abort();
    await expect(request).rejects.toMatchObject({ name: 'AbortError' });
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect([...w.google.files.values()].map((f) => f.name)).not.toContain('aborted');
  });

  it('hold requests back until they are let go, and an aborted one leaves nothing behind', async () => {
    const w = world();
    const ann = w.person('ann@gmail.com');
    const letGo = w.google.hold(to('/files'));
    const names = () => [...w.google.files.values()].map((f) => f.name);
    const stop = new AbortController();
    const aborted = ann.fetch(`${DRIVE}/files`, {
      method: 'POST',
      body: JSON.stringify({ name: 'aborted' }),
      headers: { 'content-type': 'application/json' },
      signal: stop.signal,
    });
    const held = createFile(ann, { name: 'held' });
    await expect.poll(() => w.google.requests).toHaveLength(2);
    stop.abort();
    await expect(aborted).rejects.toMatchObject({ name: 'AbortError' });
    expect(names()).not.toContain('held');
    letGo();
    expect((await held).status).toBe(200);
    await createFile(ann, { name: 'later' });
    expect(names()).toEqual(expect.arrayContaining(['held', 'later']));
    expect(names()).not.toContain('aborted');
  });

  it('leave part of a broken upload with Google, which can be resumed', async () => {
    const w = world();
    const ann = w.person('ann@gmail.com');
    const bytes = new Uint8Array(4 * CHUNK).map((_, i) => i % 256);
    const started = await startResumable(ann, { name: 'big' }, { size: bytes.length });
    const url = started.headers.get('location')!;
    w.google.fail(to('upload_id'), 'network', 2);
    // As when a browser repeats the request by itself, which must not count twice.
    await expect(send(ann, 'PUT', url, { body: bytes })).rejects.toThrow(TypeError);
    await expect(send(ann, 'PUT', url, { body: bytes })).rejects.toThrow(TypeError);
    const all = bytes.length;
    const status = await send(ann, 'PUT', url, { headers: { 'content-range': `bytes */${all}` } });
    expect(status.headers.get('range')).toBe(`bytes=0-${2 * CHUNK - 1}`);
    const { body } = await send(ann, 'PUT', url, {
      body: bytes.slice(2 * CHUNK),
      headers: { 'content-range': `bytes ${2 * CHUNK}-${all - 1}/${all}` },
    });
    expect(w.google.files.get(body.id)?.content).toEqual(bytes);
  });

  it('forget an upload session after a week', async () => {
    const w = world();
    const ann = w.person('ann@gmail.com');
    const url = (await startResumable(ann, { name: 'late' })).headers.get('location')!;
    w.advance(7 * DAY);
    expect((await send(ann, 'PUT', url, { body: 'x' })).status).toBe(404);
  });

  it('refuse an upload whose person lost access since the start', async () => {
    const w = world();
    const [ann, bob] = [w.person('ann@gmail.com'), w.person('bob@gmail.com')];
    const { id } = (await putText(ann, { create: { name: 'doc' } }, 'old')).body;
    const role = { type: 'user', role: 'writer', emailAddress: bob.email };
    await send(ann, 'POST', `${DRIVE}/files/${id}/permissions`, { json: role });
    w.google.grant(bob.user, [id]);
    const url = (await startResumable(bob, {}, { id })).headers.get('location')!;
    await send(ann, 'DELETE', `${DRIVE}/files/${id}/permissions/${bob.id}`);
    expect((await send(bob, 'PUT', url, { body: 'new' })).status).toBe(404);
    expect(new TextDecoder().decode(w.google.files.get(id)!.content)).toBe('old');
  });
});

describe('headers', () => {
  it('carry the fake clock and let the page read them', async () => {
    const w = world();
    const ann = w.person('ann@gmail.com');
    const origin = 'https://app.example';
    const { headers } = await send(ann, 'GET', `${DRIVE}/files`, { headers: { origin } });
    expect(headers.get('date')).toBe(new Date(w.now()).toUTCString());
    expect(headers.get('access-control-allow-origin')).toBe(origin);
    const preflight = await w.google.handle(
      new Request(`${DRIVE}/files`, {
        method: 'OPTIONS',
        headers: { origin, 'access-control-request-headers': 'authorization,content-range' },
      }),
    );
    expect(preflight.headers.get('access-control-allow-headers')).toBe(
      'authorization,content-range',
    );
    expect(w.google.requests).toHaveLength(1);
  });
});

describe('calendars', () => {
  it('shows a test the calendars and events as the app sent them', async () => {
    const w = world();
    const ann = w.person('ann@gmail.com');
    const app = { fetch: w.google.fetchFor(ann.user, ['calendar.app.created']) };
    const json = { summary: 'Deedbox', timeZone: 'Asia/Tokyo' };
    const { id } = (await send(app, 'POST', `${CALENDAR}/calendars`, { json })).body;
    const event = { id: 'dbevent', start: { date: '2027-01-01' }, end: { date: '2027-01-02' } };
    await send(app, 'POST', `${CALENDAR}/calendars/${id}/events`, { json: event });
    const { start, end } = event;
    expect(w.google.calendars(ann.user)).toEqual([
      { id, ...json, events: [{ id: 'dbevent', body: { start, end } }] },
    ]);
    const primaryUrl = `${CALENDAR}/calendars/primary/events`;
    expect((await send(app, 'POST', primaryUrl, { json: event })).status).toBe(404);
  });
});

describe('inspection', () => {
  it('returns the same person for the same address', () => {
    const { google } = world();
    const ann = google.user('Ann@gmail.com', { name: 'Ann' });
    expect(google.user('ann@gmail.com')).toBe(ann);
    expect(ann).toMatchObject({ email: 'ann@gmail.com', workspace: false, canCreateDrives: false });
    expect(google.user('w@example.com', { workspace: true }).canCreateDrives).toBe(true);
  });

  it('shows files after a change through the API', async () => {
    const w = world();
    const ann = w.person('ann@gmail.com');
    const { id } = (await createFile(ann, { name: 'a', appProperties: { k: 'v' } })).body;
    await updateFile(ann, id, { trashed: true });
    expect(w.google.files.get(id)).toMatchObject({
      name: 'a',
      appProperties: { k: 'v' },
      trashed: true,
      owner: ann.id,
    });
    expect((await getFile(ann, id)).body.trashed).toBe(true);
  });
});
