import { describe } from 'vitest';
import { calendarContract } from './contract/calendar.ts';
import type { Person } from './contract/client.ts';
import { driveContract } from './contract/drive.ts';

// Access tokens of two real accounts for one OAuth client, with the scopes drive.file,
// drive.appdata and calendar.app.created. The suite deletes what it creates.
const {
  DEEDBOX_LIVE_TOKEN: token,
  DEEDBOX_LIVE_TOKEN_2: token2,
  DEEDBOX_LIVE_EMAIL_2: email2,
} = process.env;

const person = (accessToken: string): Person => ({
  fetch: (input, init) => {
    const request = new Request(input, init);
    request.headers.set('authorization', `Bearer ${accessToken}`);
    return fetch(request);
  },
});

describe.runIf(token)('a real account', () => {
  driveContract(() => {
    if (!token || !token2 || !email2) {
      throw new Error('Set DEEDBOX_LIVE_TOKEN, DEEDBOX_LIVE_TOKEN_2 and DEEDBOX_LIVE_EMAIL_2');
    }
    return { me: person(token), other: { ...person(token2), email: email2 } };
  });
  calendarContract(() => ({ me: person(token!), other: { ...person(token2!), email: email2! } }));
});
