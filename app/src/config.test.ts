import { expect, it } from 'vitest';
import { readConfig } from './config.ts';

it('has the public defaults', () => {
  expect(readConfig({})).toMatchObject({
    driveScope: 'drive.file',
    calendar: true,
    gmailImport: false,
    aiEndpoint: null,
    pseudo: false,
  });
});

it('reads the environment', () => {
  const config = readConfig({
    VITE_GOOGLE_CLIENT_ID: 'mine.apps.googleusercontent.com',
    VITE_DRIVE_SCOPE: 'drive',
    VITE_CALENDAR: 'off',
    VITE_GMAIL_IMPORT: 'on',
  });
  expect(config).toMatchObject({
    clientId: 'mine.apps.googleusercontent.com',
    calendar: false,
    gmailImport: true,
  });
  expect(config.has('drive')).toBe(true);
  expect(readConfig({}).has('drive')).toBe(false);
});

it('refuses a mistyped switch instead of using the default', () => {
  expect(() => readConfig({ VITE_CALENDAR: 'false' })).toThrow('VITE_CALENDAR');
});

it('is frozen', () => {
  expect(Object.isFrozen(readConfig({}))).toBe(true);
});
