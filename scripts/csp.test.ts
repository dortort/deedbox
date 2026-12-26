import { expect, it, vi } from 'vitest';
import { GMAIL_HOST, appPolicy, narrowedPolicy, policyHosts, sitePolicy } from './csp.ts';

vi.mock('../app/src/ai/hosts.ts', () => ({
  aiHosts: {
    openai: ['https://api.openai.com'],
    webgpu: ['https://huggingface.co', 'https://*.hf.co'],
  },
}));

const open = { gmailHost: null, aiEndpoint: null };
const full = { gmailHost: GMAIL_HOST, aiEndpoint: 'https://ai.example.org:8443/v1' };

function directive(policy: string, name: string): string[] {
  const found = policy.split('; ').find((part) => part.startsWith(`${name} `));
  return found?.split(' ').slice(1) ?? [];
}

it('writes the public app policy', () => {
  expect(appPolicy(open, 'sha256-abc=')).toBe(
    [
      "default-src 'none'",
      "base-uri 'none'",
      "form-action 'none'",
      "script-src 'self' 'wasm-unsafe-eval' https://accounts.google.com/gsi/client https://apis.google.com/js/api.js https://apis.google.com/_/scs/ 'sha256-abc='",
      "style-src 'self'",
      "font-src 'self' blob:",
      "manifest-src 'self'",
      "worker-src 'self' blob:",
      "img-src 'self' blob: data:",
      "connect-src 'self' https://www.googleapis.com https://oauth2.googleapis.com/revoke https://accounts.google.com/gsi/ https://api.openai.com https://huggingface.co https://*.hf.co",
      'frame-src https://accounts.google.com/gsi/ https://docs.google.com',
    ].join('; '),
  );
});

it('opens a host only for the capability that needs it', () => {
  expect(directive(appPolicy(open, ''), 'connect-src')).not.toContain(
    'https://gmail.googleapis.com',
  );
  const sources = directive(appPolicy(full, ''), 'connect-src');
  expect(sources).toContain('https://gmail.googleapis.com');
  expect(sources).toContain('https://ai.example.org:8443');
});

it('never allows inline code', () => {
  for (const policy of [appPolicy(full, 'sha256-x'), sitePolicy()]) {
    expect(policy).not.toContain('unsafe-inline');
    expect(policy).not.toContain("'unsafe-eval'");
  }
});

it('narrows the AI hosts to the provider that is on', () => {
  const google =
    "connect-src 'self' https://www.googleapis.com https://oauth2.googleapis.com/revoke";
  expect(narrowedPolicy(open, null)).toBe(`${google} https://accounts.google.com/gsi/`);
  for (const provider of ['unknown', 'constructor', 'custom', 'https://evil.example']) {
    expect(narrowedPolicy(open, provider)).toBe(narrowedPolicy(open, null));
  }
  expect(directive(narrowedPolicy(open, 'openai'), 'connect-src')).toContain(
    'https://api.openai.com',
  );
  expect(narrowedPolicy(open, 'openai')).not.toContain('huggingface');
  expect(narrowedPolicy(full, null)).toBe(
    `${google} https://accounts.google.com/gsi/ https://gmail.googleapis.com`,
  );
  expect(narrowedPolicy(full, 'custom')).toContain('https://ai.example.org:8443');
});

it('lets site pages reach only this origin, and offline pages nothing', () => {
  expect(sitePolicy()).not.toContain('https:');
  expect(directive(sitePolicy(), 'media-src')).toEqual(["'self'"]);
  expect(directive(sitePolicy(), 'connect-src')).toEqual(["'self'"]);
  expect(directive(sitePolicy({ offline: true }), 'connect-src')).toEqual(["'none'"]);
});

it('lists the hosts of every directive once', () => {
  expect(policyHosts(open)).toEqual([
    '*.hf.co',
    'accounts.google.com',
    'api.openai.com',
    'apis.google.com',
    'docs.google.com',
    'huggingface.co',
    'oauth2.googleapis.com',
    'www.googleapis.com',
  ]);
});
