import { APP_ORIGIN } from '../../../../extension/origins.ts';

export const storePage = (id: string): string => `https://chromewebstore.google.com/detail/${id}`;

/** Whether the published extension would work here: in Chrome on a computer, at its one address. */
export function isOffered(browser = navigator, origin?: string): boolean {
  const { userAgentData } = browser as { userAgentData?: { mobile: boolean } };
  // Node, where the integration tests list the panels, has a navigator but no location.
  return userAgentData?.mobile === false && (origin ?? location.origin) === APP_ORIGIN;
}
