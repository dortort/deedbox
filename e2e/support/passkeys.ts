import type { Page } from '@playwright/test';

/** What the fingerprint reader of a device does. */
export interface Reader {
  /** Whether the finger is the right one. */
  accept(yes: boolean): Promise<void>;
  /** As when somebody deletes the passkey in their password manager. */
  forget(): Promise<void>;
}

export async function fitReader(page: Page, o: { secret: boolean }): Promise<Reader> {
  const devtools = await page.context().newCDPSession(page);
  await devtools.send('WebAuthn.enable');
  const { authenticatorId } = await devtools.send('WebAuthn.addVirtualAuthenticator', {
    options: {
      protocol: 'ctap2',
      ctap2Version: 'ctap2_1',
      transport: 'internal',
      hasResidentKey: true,
      hasUserVerification: true,
      hasPrf: o.secret,
      isUserVerified: true,
      automaticPresenceSimulation: true,
    },
  });
  return {
    async accept(isUserVerified) {
      await devtools.send('WebAuthn.setUserVerified', { authenticatorId, isUserVerified });
    },
    async forget() {
      await devtools.send('WebAuthn.clearCredentials', { authenticatorId });
    },
  };
}
