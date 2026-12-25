import { afterEach, expect, it, vi } from 'vitest';
import { b64url } from '../core/crypto.ts';
import { browserPasskeys } from './passkeys.ts';

const ANN = { memberId: 'ann', email: 'ann@example.com', name: 'Ann', photoUrl: null };
const PASSKEY = { credential: b64url.encode(new Uint8Array([1, 2])), salt: 'c2FsdA' };

afterEach(() => vi.unstubAllGlobals());

function answering(first?: BufferSource) {
  const credential = {
    rawId: new Uint8Array([1, 2]).buffer,
    getClientExtensionResults: () => (first ? { prf: { results: { first } } } : {}),
  } as unknown as Credential;
  const create = vi.fn<CredentialsContainer['create']>(async () => credential);
  const get = vi.fn<CredentialsContainer['get']>(async () => credential);
  return { create, get, passkeys: browserPasskeys({ create, get }, 'deedbox.example') };
}

it('makes a new passkey each time, on this device and with a check of the person', async () => {
  const { create, passkeys } = answering();
  const made = [await passkeys.create(ANN), await passkeys.create(ANN)];
  expect(made[0]?.credential).toBe(PASSKEY.credential);
  expect(made[0]?.salt).not.toBe(made[1]?.salt);
  const [first, second] = create.mock.calls.map(([o]) => o?.publicKey);
  expect(first).toMatchObject({
    rp: { id: 'deedbox.example', name: 'Deedbox' },
    user: { name: 'ann@example.com' },
    authenticatorSelection: { authenticatorAttachment: 'platform', userVerification: 'required' },
  });
  expect(first?.user.id).not.toEqual(second?.user.id);
});

it('gives the secret, whichever way the browser hands it over', async () => {
  const bytes = new Uint8Array(40).fill(7);
  for (const first of [bytes.slice(8).buffer, bytes.subarray(8)]) {
    const { get, passkeys } = answering(first);
    expect(await passkeys.ask(PASSKEY)).toEqual(new Uint8Array(32).fill(7));
    expect(get.mock.calls[0]?.[0]?.publicKey).toMatchObject({
      allowCredentials: [{ id: new Uint8Array([1, 2]) }],
      userVerification: 'required',
    });
  }
});

it('takes no secret, or one of another length, for none', async () => {
  expect(await answering().passkeys.ask(PASSKEY)).toBeNull();
  expect(await answering(new Uint8Array(16)).passkeys.ask(PASSKEY)).toBeNull();
});

it('an answer that never came is not a yes', async () => {
  const none = browserPasskeys({ create: async () => null, get: async () => null }, 'x');
  await expect(none.create(ANN)).rejects.toThrow('no passkey');
  await expect(none.ask(PASSKEY)).rejects.toThrow('no passkey');
});

it('is available only where the device itself can check the person', async () => {
  const check = vi.fn(async () => true);
  const { passkeys } = answering();
  expect(await passkeys.available()).toBe(false);
  vi.stubGlobal('PublicKeyCredential', { isUserVerifyingPlatformAuthenticatorAvailable: check });
  expect(await passkeys.available()).toBe(true);
  expect(await browserPasskeys(undefined, 'x').available()).toBe(false);
  check.mockRejectedValue(new Error('refused'));
  expect(await passkeys.available()).toBe(false);
});
