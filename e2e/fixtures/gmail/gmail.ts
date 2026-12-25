import { randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { samplePdf } from '@deedbox/app/src/preview/testing.ts';

const page = readFileSync(join(import.meta.dirname, 'message.html'));

export const service = samplePdf([
  { title: 'Boiler service record', lines: ['14 Mill Lane, Ashford', 'Serviced 9 February 2027'] },
]);
/** More than one part of the protocol, and nothing that a wrong order would hide. */
export const photo = Buffer.concat([
  readFileSync(join(import.meta.dirname, '../scans/letter.jpg')),
  randomBytes(9 * 1024 * 1024),
]);

const FILES = new Map([
  ['0.1', { type: 'application/pdf', content: Buffer.from(service) }],
  ['0.2', { type: 'image/jpeg', content: photo }],
]);

export interface Mail {
  handle(request: Request): Promise<Response>;
  /** Sends the photo on to the other address of Gmail, which its own pages may not read. */
  redirect: boolean;
  /** Answers with a page to sign in, as after the end of the session. */
  signedOut: boolean;
}

/** Gmail with one open email that has two attachments. */
export function gmail(): Mail {
  return {
    redirect: false,
    signedOut: false,
    async handle(request) {
      const url = new URL(request.url);
      const id = url.searchParams.get('attid');
      if (url.pathname === '/favicon.ico') return new Response(null, { status: 204 });
      if (id === null) {
        return new Response(page, { headers: { 'content-type': 'text/html; charset=utf-8' } });
      }
      if (this.signedOut) {
        return new Response('<title>Sign in</title>', { headers: { 'content-type': 'text/html' } });
      }
      if (this.redirect && id === '0.2' && url.hostname === 'mail.google.com') {
        const location = `https://mail-attachment.googleusercontent.com/attachment/?attid=${id}`;
        return new Response(null, { status: 302, headers: { location } });
      }
      const file = FILES.get(id);
      if (!file) return new Response('Not found', { status: 404 });
      return new Response(file.content, { headers: { 'content-type': file.type } });
    },
  };
}
