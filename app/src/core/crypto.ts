export type Bytes = Uint8Array<ArrayBuffer>;

export interface SealedBytes {
  iv: Bytes;
  c: Bytes;
}

export interface WrappedKey {
  iv: string;
  wrapped: string;
}

const AES = { name: 'AES-GCM', length: 256 } as const;
const USES: KeyUsage[] = ['encrypt', 'decrypt', 'wrapKey', 'unwrapKey'];

export function randomBytes(length: number): Bytes {
  return crypto.getRandomValues(new Uint8Array(length));
}

export async function deriveKey(
  passphrase: string,
  salt: Bytes,
  iterations: number,
): Promise<CryptoKey> {
  // The same passphrase typed on two keyboards can differ in its code points.
  const secret = new TextEncoder().encode(passphrase.normalize('NFC'));
  const base = await crypto.subtle.importKey('raw', secret, 'PBKDF2', false, ['deriveKey']);
  const how = { name: 'PBKDF2', hash: 'SHA-256', salt, iterations };
  return crypto.subtle.deriveKey(how, base, AES, false, USES);
}

export async function hkdfKey(
  secret: Bytes,
  info: string,
  salt: Bytes = new Uint8Array(0),
): Promise<CryptoKey> {
  const base = await crypto.subtle.importKey('raw', secret, 'HKDF', false, ['deriveKey']);
  const how = { name: 'HKDF', hash: 'SHA-256', salt, info: new TextEncoder().encode(info) };
  return crypto.subtle.deriveKey(how, base, AES, false, USES);
}

function gcm(iv: Bytes, aad?: Bytes): AesGcmParams {
  return { name: 'AES-GCM', iv, ...(aad && { additionalData: aad }) };
}

export async function seal(key: CryptoKey, bytes: Bytes, aad?: Bytes): Promise<SealedBytes> {
  const iv = randomBytes(12);
  return { iv, c: new Uint8Array(await crypto.subtle.encrypt(gcm(iv, aad), key, bytes)) };
}

export async function open(key: CryptoKey, sealed: SealedBytes, aad?: Bytes): Promise<Bytes> {
  return new Uint8Array(await crypto.subtle.decrypt(gcm(sealed.iv, aad), key, sealed.c));
}

export async function wrapKey(wrapping: CryptoKey, key: CryptoKey): Promise<WrappedKey> {
  const iv = randomBytes(12);
  const wrapped = await crypto.subtle.wrapKey('raw', key, wrapping, gcm(iv));
  return { iv: b64url.encode(iv), wrapped: b64url.encode(new Uint8Array(wrapped)) };
}

export function unwrapKey(
  wrapping: CryptoKey,
  wrapped: WrappedKey,
  o: { extractable?: boolean } = {},
): Promise<CryptoKey> {
  const iv = b64url.decode(wrapped.iv);
  const bytes = b64url.decode(wrapped.wrapped);
  const extractable = o.extractable ?? false;
  return crypto.subtle.unwrapKey('raw', bytes, wrapping, gcm(iv), AES, extractable, USES);
}

export const b64url: { encode(bytes: Bytes): string; decode(text: string): Bytes } = {
  encode(bytes) {
    let binary = '';
    for (const byte of bytes) binary += String.fromCharCode(byte);
    return btoa(binary).replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '');
  },
  decode(text) {
    const binary = atob(text.replaceAll('-', '+').replaceAll('_', '/'));
    return Uint8Array.from(binary, (char) => char.charCodeAt(0));
  },
};
