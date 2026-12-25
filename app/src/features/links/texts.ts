import { formatInstant } from '../../i18n/format.ts';
import type { ShareLink } from '../../vault/formats.ts';
import { t } from './strings.ts';

const UNLOCK = '/unlock/';

type Told = Pick<ShareLink, 'recipient' | 'passphrase' | 'expiresAt'>;

/** Never says what the passphrase is, nor the name of a document that has one. */
function sentences({ expiresAt, passphrase, recipient }: Told, url?: string): string {
  const parts = [
    t('body'),
    url !== undefined && `${t('bodyUrl')}\n${url}`,
    url !== undefined && recipient !== null && t('bodyWho', { email: recipient }),
    passphrase && `${t('bodyLocked')}\n${new URL(UNLOCK, location.origin).href}`,
    t('bodyUntil', { date: formatInstant(expiresAt) }),
  ];
  return parts.filter(Boolean).join('\n\n');
}

/** For the email of Google, which has the link and the address itself. */
export const invitation = (told: Told): string => sentences(told);

/** Opens the email program with everything but the passphrase. */
export function mailto(link: ShareLink): string {
  const to = encodeURIComponent(link.recipient ?? '').replace('%40', '@');
  // A line break in an address of an email is CR and LF.
  const body = sentences(link, link.url).replaceAll('\n', '\r\n');
  return `mailto:${to}?subject=${encodeURIComponent(t('subject'))}&body=${encodeURIComponent(body)}`;
}
