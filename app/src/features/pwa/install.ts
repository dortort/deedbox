import { signal } from '@preact/signals';
import { openDialog } from '../../shell/dialogs.tsx';
import type { PrefsDoc } from '../../vault/formats.ts';
import type { OpenVault } from '../../vault/open.ts';

interface InstallOffer extends Event {
  prompt(): Promise<unknown>;
}

const offer = signal<InstallOffer | null>(null);

function take(event: Event): void {
  event.preventDefault();
  offer.value = event as InstallOffer;
}

function forget(): void {
  offer.value = null;
}

/** Chromium offers it once per page, so an offer outlives a sign-out. */
export function watchOffers(target: EventTarget): () => void {
  target.addEventListener('beforeinstallprompt', take);
  target.addEventListener('appinstalled', forget);
  return () => {
    target.removeEventListener('beforeinstallprompt', take);
    target.removeEventListener('appinstalled', forget);
  };
}

type Device = Pick<Navigator, 'userAgent' | 'maxTouchPoints'>;

/** An iPad says that it is a Mac, but no Mac has a touch screen. */
export function isApplePhoneOrTablet({ userAgent, maxTouchPoints }: Device): boolean {
  return /iPhone|iPad/.test(userAgent) || (/Macintosh/.test(userAgent) && maxTouchPoints > 1);
}

/** Only there no page can offer to install itself, so the person has to be told how. */
export function needsHelp(): boolean {
  return isApplePhoneOrTablet(navigator) && !matchMedia('(display-mode: standalone)').matches;
}

export function canInstall(): boolean {
  return offer.value !== null || needsHelp();
}

export async function install(): Promise<void> {
  const present = offer.peek();
  if (!present) {
    await openDialog(() => import('./HowTo.tsx'), {});
    return;
  }
  // It can be used only once, whatever the person answers.
  forget();
  await present.prompt();
}

const HINT = 'installHintClosed';

const prefsOf = (v: OpenVault) => v.app.private.doc<PrefsDoc>('prefs.json');

export function wantsHint(v: OpenVault): boolean {
  return needsHelp() && prefsOf(v).value.value?.ui?.[HINT]?.v !== true;
}

export function closeHint(v: OpenVault): Promise<void> {
  return prefsOf(v).edit((e) => e.set(['ui', HINT], true));
}
