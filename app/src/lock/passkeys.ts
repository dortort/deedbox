import { b64url, randomBytes } from '../core/crypto.ts';
import type { Bytes } from '../core/crypto.ts';
import type { Account } from '../google/auth.ts';

/** A passkey, and what it makes its secret from. Both are kept, because neither is secret. */
export interface Passkey {
  credential: string;
  salt: string;
}

export interface Passkeys {
  /** Whether this device can recognise its owner, by a fingerprint, a face or a PIN. */
  available(): Promise<boolean>;
  /** Asks the person to make one. Rejects when they decline. */
  create(account: Account): Promise<Passkey>;
  /**
   * Resolves once the device has recognised the person, with the secret of the passkey. Null in a
   * browser that gets none, which only this call shows for certain.
   */
  ask(passkey: Passkey): Promise<Bytes | null>;
}

type Container = Pick<CredentialsContainer, 'create' | 'get'>;

function secretOf(credential: PublicKeyCredential): Bytes | null {
  const secret = credential.getClientExtensionResults().prf?.results?.first;
  if (!secret) return null;
  const bytes = ArrayBuffer.isView(secret)
    ? new Uint8Array(secret.buffer, secret.byteOffset, secret.byteLength)
    : new Uint8Array(secret);
  return bytes.length === 32 ? new Uint8Array(bytes) : null;
}

export function browserPasskeys(credentials: Container | undefined, host: string): Passkeys {
  return {
    async available() {
      if (!credentials || !('PublicKeyCredential' in globalThis)) return false;
      return PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable().catch(() => false);
    },

    async create({ email, name }) {
      const salt = randomBytes(32);
      const made = await credentials?.create({
        publicKey: {
          rp: { id: host, name: 'Deedbox' },
          // A new ID each time. With the same one, a password manager that serves several devices
          // would replace the passkey that locks another of them.
          user: { id: randomBytes(16), name: email, displayName: name },
          // Nobody checks the answer: only the secret, or the word of this device, counts.
          challenge: randomBytes(32),
          pubKeyCredParams: [
            { type: 'public-key', alg: -7 },
            { type: 'public-key', alg: -257 },
          ],
          authenticatorSelection: {
            authenticatorAttachment: 'platform',
            // Some password managers give a secret only for passkeys of this kind.
            residentKey: 'required',
            requireResidentKey: true,
            userVerification: 'required',
          },
          extensions: { prf: { eval: { first: salt } } },
        },
      });
      if (!made) throw new Error('no passkey was made');
      return {
        credential: b64url.encode(new Uint8Array((made as PublicKeyCredential).rawId)),
        salt: b64url.encode(salt),
      };
    },

    async ask({ credential, salt }) {
      const answer = await credentials?.get({
        publicKey: {
          rpId: host,
          challenge: randomBytes(32),
          allowCredentials: [
            { type: 'public-key', id: b64url.decode(credential), transports: ['internal'] },
          ],
          userVerification: 'required',
          extensions: { prf: { eval: { first: b64url.decode(salt) } } },
        },
      });
      if (!answer) throw new Error('no passkey answered');
      return secretOf(answer as PublicKeyCredential);
    },
  };
}
