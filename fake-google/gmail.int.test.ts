import { describe, expect, it } from 'vitest';
import { send } from './contract/client.ts';
import type { FakeMail } from './index.ts';
import { world } from './test/world.ts';

const GMAIL = 'https://gmail.googleapis.com/gmail/v1/users/me';

const mail = (id: string, extra: Partial<FakeMail> = {}): FakeMail => ({
  id,
  from: 'Water Works <bills@water.example>',
  subject: `Bill ${id}`,
  date: '2027-01-01T00:00:00Z',
  attachments: [
    { filename: `${id}.pdf`, mimeType: 'application/pdf', data: new TextEncoder().encode(id) },
  ],
  ...extra,
});

function inbox(...mails: FakeMail[]) {
  const w = world();
  const ann = w.person('ann@gmail.com');
  for (const m of mails) w.google.deliverMail(ann.user, m);
  const as = (scope: string) => ({ fetch: w.google.fetchFor(ann.user, [scope]) });
  const reader = as('gmail.readonly');
  const find = async (q: string, query = {}) => {
    const { body } = await send(reader, 'GET', `${GMAIL}/messages`, { query: { q, ...query } });
    return ((body.messages ?? []) as { id: string }[]).map((m) => m.id);
  };
  return { ann, as, reader, find };
}

describe('messages.list', () => {
  it('searches the way the Gmail source does', async () => {
    const { find } = inbox(
      mail('a'),
      mail('b', { from: 'x@shop.example', to: 'ann+deedbox@gmail.com' }),
      mail('c', { attachments: [], date: '2027-02-01T00:00:00Z' }),
      mail('d', { labels: ['SPAM'] }),
    );
    expect(await find('has:attachment')).toEqual(['a', 'b']);
    expect(await find('from:water.example')).toEqual(['c', 'a']);
    expect(await find('from:bills@water.example has:attachment')).toEqual(['a']);
    expect(await find('to:ann+deedbox@gmail.com')).toEqual(['b']);
    expect(await find('{from:shop.example filename:a.pdf}')).toEqual(['a', 'b']);
    expect(await find('from:shop.example OR subject:"bill a"')).toEqual(['a', 'b']);
    expect(await find('-from:shop.example filename:pdf')).toEqual(['a']);
    const january = Date.parse('2027-01-15T00:00:00Z') / 1000;
    expect(await find(`after:${january}`)).toEqual(['c']);
    expect(await find(`before:${january}`)).toEqual(['a', 'b']);
    expect(await find('from:water.example', { includeSpamTrash: true })).toContain('d');
  });

  it('leaves out the key when nothing matches, and pages', async () => {
    const { reader } = inbox(mail('a'), mail('b'));
    const list = (query: Record<string, string | number>) =>
      send(reader, 'GET', `${GMAIL}/messages`, { query });
    expect((await list({ q: 'from:nobody.example' })).body).not.toHaveProperty('messages');
    const first = (await list({ maxResults: 1 })).body;
    expect(first.messages).toHaveLength(1);
    const next = (await list({ maxResults: 1, pageToken: first.nextPageToken })).body;
    expect(next.messages[0].id).not.toBe(first.messages[0].id);
  });

  it('needs more than the metadata scope for a search', async () => {
    const { as } = inbox();
    const query = { q: 'has:attachment' };
    const refused = await send(as('gmail.metadata'), 'GET', `${GMAIL}/messages`, { query });
    expect(refused.status).toBe(403);
    expect((await send(as('drive.file'), 'GET', `${GMAIL}/messages`)).status).toBe(403);
  });
});

describe('messages.get', () => {
  it('has a nested tree whose attachment IDs change with every read', async () => {
    const { reader } = inbox(mail('a'));
    const read = async () => {
      const { body } = await send(reader, 'GET', `${GMAIL}/messages/a`);
      const part = body.payload.parts.find((p: { filename: string }) => p.filename);
      return { body, part };
    };
    const [one, two] = [await read(), await read()];
    expect(one.body.payload.headers).toContainEqual({ name: 'Subject', value: 'Bill a' });
    expect(one.body.payload.parts[0].mimeType).toBe('multipart/alternative');
    expect(one.part).toMatchObject({ filename: 'a.pdf', mimeType: 'application/pdf' });
    expect(one.part.body.attachmentId).not.toBe(two.part.body.attachmentId);
    for (const { part } of [one, two]) {
      const url = `${GMAIL}/messages/a/attachments/${part.body.attachmentId}`;
      const { data, size } = (await send(reader, 'GET', url)).body;
      expect(Buffer.from(data, 'base64url').toString()).toBe('a');
      expect(size).toBe(1);
    }
    expect((await send(reader, 'GET', `${GMAIL}/messages/zz`)).status).toBe(404);
  });
});
