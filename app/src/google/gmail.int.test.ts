import type { FakeUser } from '@deedbox/fake-google';
import { beforeEach, expect, it, vi } from 'vitest';
import { world } from '../../test/world.ts';
import type { World } from '../../test/world.ts';
import type { App } from '../app.ts';
import type { Gis } from './gis.ts';
import { createGmail } from './gmail.ts';
import { connectGmail, endGmailSession, gmailToken } from './gmailSessions.ts';

const SCOPE = 'https://www.googleapis.com/auth/gmail.readonly';

let w: World;
let app: App;
let mailbox: FakeUser;
beforeEach(async () => {
  w = world();
  app = await w.app(w.person('sam'));
  mailbox = w.google.user('sam@gmail.com');
});

const answer = (scopes = [SCOPE]) =>
  vi.fn<Gis['requestToken']>(async () => ({
    token: w.google.token(mailbox, scopes, 3600),
    expiresIn: 3600,
    scopes,
  }));

it('asks for one mailbox with one permission, and keeps it for an hour', async () => {
  const ask = answer();
  expect(await connectGmail(app, undefined, ask)).toBe('sam@gmail.com');
  expect(ask).toHaveBeenCalledWith({ scope: SCOPE, prompt: 'select_account', only: true });
  expect(gmailToken(app, 'sam@gmail.com')).toMatch(/^ya29/);
  // The one for Drive is another person's here, and stays as it was.
  expect(await app.auth.token()).not.toBe(gmailToken(app, 'sam@gmail.com'));
  await w.clock.advance(3600_000);
  expect(gmailToken(app, 'sam@gmail.com')).toBeNull();

  await connectGmail(app, 'sam@gmail.com', ask);
  expect(ask).toHaveBeenLastCalledWith({
    scope: SCOPE,
    prompt: '',
    hint: 'sam@gmail.com',
    only: true,
  });
  endGmailSession(app, 'sam@gmail.com');
  expect(gmailToken(app, 'sam@gmail.com')).toBeNull();
});

it('refuses another account than the one it asked for, and one without the permission', async () => {
  const wrong = connectGmail(app, 'ann@gmail.com', answer());
  await expect(wrong).rejects.toMatchObject({ name: 'AccountMismatch' });
  const without = connectGmail(app, undefined, answer(['openid']));
  await expect(without).rejects.toMatchObject({ kind: 'scope-missing' });
  expect(gmailToken(app, 'sam@gmail.com')).toBeNull();
});

it('keeps nothing when the person signs out before Google has answered', async () => {
  const ask = answer();
  const connecting = connectGmail(app, undefined, async (r) => {
    await app.auth.signOut();
    return ask(r);
  });
  await expect(connecting).rejects.toThrow('signed-out');
  expect(gmailToken(app, 'sam@gmail.com')).toBeNull();
});

it('finds mail over several pages', async () => {
  for (let i = 0; i < 501; i++) {
    const data = new Uint8Array([i % 256]);
    w.google.deliverMail(mailbox, {
      id: `m${i}`,
      from: 'a@b.example',
      subject: '',
      date: new Date(w.clock.now() - i * 1000).toISOString(),
      attachments: [{ filename: 'a.pdf', mimeType: 'application/pdf', data }],
    });
  }
  const token = w.google.token(mailbox, [SCOPE]);
  const gmail = createGmail({ http: app.http, token });
  const ids = await gmail.search('has:attachment');
  expect(ids).toHaveLength(501);
  expect([ids[0], ids[500]]).toEqual(['m0', 'm500']);
  expect(await gmail.search('from:nobody.example')).toEqual([]);
  const { payload } = await gmail.message('m255');
  const attachment = payload?.parts?.at(-1)?.body?.attachmentId ?? '';
  expect(await gmail.attachment('m255', attachment)).toEqual(new Uint8Array([255]));
});
