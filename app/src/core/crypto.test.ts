import { expect, it } from 'vitest';
import {
  b64url,
  deriveKey,
  hkdfKey,
  open,
  randomBytes,
  seal,
  unwrapKey,
  wrapKey,
} from './crypto.ts';

const text = (value: string) => new TextEncoder().encode(value);
const FAILED = { name: 'OperationError' };
const key = () => hkdfKey(randomBytes(32), 'test');

it('opens what it sealed, with a fresh IV each time', async () => {
  const k = await key();
  const first = await seal(k, text('secret'), text('page/field'));
  const second = await seal(k, text('secret'), text('page/field'));
  expect(await open(k, first, text('page/field'))).toEqual(text('secret'));
  expect(first.iv).not.toEqual(second.iv);
  expect(first.c).not.toEqual(second.c);
});

it('refuses another key, other additional data and changed bytes', async () => {
  const k = await key();
  const sealed = await seal(k, text('secret'), text('a'));
  await expect(open(await key(), sealed, text('a'))).rejects.toMatchObject(FAILED);
  await expect(open(k, sealed, text('b'))).rejects.toMatchObject(FAILED);
  await expect(open(k, sealed)).rejects.toMatchObject(FAILED);
  const changed = { ...sealed, c: sealed.c.map((byte, i) => (i === 0 ? byte ^ 1 : byte)) };
  await expect(open(k, changed, text('a'))).rejects.toMatchObject(FAILED);
});

it('derives the same key from the same passphrase, however it was typed', async () => {
  const salt = randomBytes(16);
  const sealed = await seal(await deriveKey('caf\u00e9', salt, 1000), text('x'));
  expect(await open(await deriveKey('cafe\u0301', salt, 1000), sealed)).toEqual(text('x'));
  await expect(open(await deriveKey('cafe', salt, 1000), sealed)).rejects.toMatchObject(FAILED);
  await expect(open(await deriveKey('caf\u00e9', salt, 1001), sealed)).rejects.toMatchObject(
    FAILED,
  );
});

it('separates keys by HKDF info', async () => {
  const secret = randomBytes(32);
  const sealed = await seal(await hkdfKey(secret, 'one'), text('x'));
  expect(await open(await hkdfKey(secret, 'one'), sealed)).toEqual(text('x'));
  await expect(open(await hkdfKey(secret, 'two'), sealed)).rejects.toMatchObject(FAILED);
});

it('wraps a key; the copy works and stays inside unless asked', async () => {
  const wrapping = await key();
  const inner = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, true, [
    'encrypt',
    'decrypt',
  ]);
  const wrapped = await wrapKey(wrapping, inner);
  const copy = await unwrapKey(wrapping, wrapped);
  expect(await open(copy, await seal(inner, text('x')))).toEqual(text('x'));
  expect(copy.extractable).toBe(false);
  expect((await unwrapKey(wrapping, wrapped, { extractable: true })).extractable).toBe(true);
  await expect(unwrapKey(await key(), wrapped)).rejects.toMatchObject(FAILED);
});

it('b64url is URL safe, has no padding and round-trips every length', () => {
  expect(b64url.encode(new Uint8Array([251, 255, 254]))).toBe('-__-');
  for (let length = 0; length < 5; length++) {
    const bytes = randomBytes(length);
    expect(b64url.decode(b64url.encode(bytes))).toEqual(bytes);
    expect(b64url.encode(bytes)).not.toContain('=');
  }
});
