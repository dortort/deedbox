import { expect, it } from 'vitest';
import { isSignInPage, parseAttachment, parseAttachments } from './gmail.ts';

const URL_1 = 'https://mail.google.com/mail/u/0/?ui=2&attid=0.1&disp=safe';

it.each([
  [`application/pdf:Policy.pdf:${URL_1}`, 'application/pdf', 'Policy.pdf'],
  [`image/png:Scan 2: page 3.png:${URL_1}`, 'image/png', 'Scan 2: page 3.png'],
  [
    `application/pdf:Mietvertrag%20K%C3%B6ln.pdf:${URL_1}`,
    'application/pdf',
    'Mietvertrag Köln.pdf',
  ],
  [`text/plain:100% done.txt:${URL_1}`, 'text/plain', '100% done.txt'],
])('reads %s', (value, type, name) => {
  expect(parseAttachment(value)).toEqual({ type, name, url: URL_1 });
});

it.each([
  '',
  'application/pdf',
  'application/pdf:Policy.pdf',
  `application/pdf::${URL_1}`,
  'application/pdf:Policy.pdf:javascript:alert(1)',
  'application/pdf:Policy.pdf:http://mail.google.com/x',
  'application/pdf:Policy.pdf:https://mail.google.com.evil.example/x',
  'application/pdf:Policy.pdf:https://mail.google.com@evil.example/x',
  'application/pdf:Policy.pdf:https://intranet.example/salaries',
])('leaves out %s', (value) => {
  expect(parseAttachment(value)).toBeNull();
});

it('takes an attachment once, however often the page names it', () => {
  const one = `application/pdf:Policy.pdf:${URL_1}`;
  const two = `image/png:Scan.png:${URL_1}2`;
  expect(parseAttachments([one, 'nonsense', two, one]).map(({ name }) => name)).toEqual([
    'Policy.pdf',
    'Scan.png',
  ]);
});

it('tells a page to sign in from an attachment that is a page itself', () => {
  const attachment = (type: string) => ({ name: 'a', type, url: URL_1 });
  expect(isSignInPage('text/html; charset=utf-8', attachment('application/pdf'))).toBe(true);
  expect(isSignInPage('text/html', attachment('text/html'))).toBe(false);
  expect(isSignInPage('application/pdf', attachment('application/pdf'))).toBe(false);
});
