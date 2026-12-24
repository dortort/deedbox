export type Bytes = Uint8Array<ArrayBuffer>;

export interface SealedBytes {
  iv: Bytes;
  c: Bytes;
}

export interface WrappedKey {
  iv: string;
  wrapped: string;
}

export function randomBytes(length: number): Bytes {
  throw new Error('not implemented');
}

export function deriveKey(passphrase: string, salt: Bytes, iterations: number): Promise<CryptoKey> {
  throw new Error('not implemented');
}

export function hkdfKey(secret: Bytes, info: string, salt?: Bytes): Promise<CryptoKey> {
  throw new Error('not implemented');
}

export function seal(key: CryptoKey, bytes: Bytes, aad?: Bytes): Promise<SealedBytes> {
  throw new Error('not implemented');
}

export function open(key: CryptoKey, sealed: SealedBytes, aad?: Bytes): Promise<Bytes> {
  throw new Error('not implemented');
}

export function wrapKey(wrapping: CryptoKey, key: CryptoKey): Promise<WrappedKey> {
  throw new Error('not implemented');
}

export function unwrapKey(
  wrapping: CryptoKey,
  wrapped: WrappedKey,
  o?: { extractable?: boolean },
): Promise<CryptoKey> {
  throw new Error('not implemented');
}

export const b64url: { encode(bytes: Bytes): string; decode(text: string): Bytes } = {
  encode() {
    throw new Error('not implemented');
  },
  decode() {
    throw new Error('not implemented');
  },
};
