import { describe } from 'vitest';
import { calendarContract } from './contract/calendar.ts';
import type { Target } from './contract/client.ts';
import { driveContract } from './contract/drive.ts';
import { FakeGoogle } from './index.ts';

describe('the fake', () => {
  const google = new FakeGoogle();
  const scopes = ['drive.file', 'drive.appdata', 'calendar.app.created'];
  const person = (email: string) => ({
    email,
    fetch: google.fetchFor(google.user(email), scopes),
  });
  const target: Target = { me: person('ann@gmail.com'), other: person('bob@gmail.com') };

  driveContract(() => target);
  calendarContract(() => target);
});
