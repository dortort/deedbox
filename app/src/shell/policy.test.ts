import { expect, it } from 'vitest';
import { narrowedPolicy } from './policy.ts';

const google =
  "connect-src 'self' https://www.googleapis.com https://oauth2.googleapis.com/revoke https://accounts.google.com/gsi/";
const plain = { gmail: false, aiEndpoint: 'https://llm.example.com/v1' };
const hosts = { anthropic: ['https://api.anthropic.com'], openai: ['https://api.openai.com'] };

it.each([
  [null, ''],
  ['anthropic', ' https://api.anthropic.com'],
  ['custom', ' https://llm.example.com'],
  ['constructor', ''],
  ['https://evil.example', ''],
])('provider %s opens only its own hosts', (provider, extra) => {
  expect(narrowedPolicy(provider, plain, hosts)).toBe(google + extra);
});

it('adds Gmail only where the build has it, and no custom host without an endpoint', () => {
  expect(narrowedPolicy('custom', { gmail: true, aiEndpoint: null }, hosts)).toBe(
    `${google} https://gmail.googleapis.com`,
  );
});
