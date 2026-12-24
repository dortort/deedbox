import type { PrefsDoc } from '../../vault/formats.ts';

/** Where a person's preferences say why Calendar reminders are not on. */
export const offerKey = (vaultId: string): string => `calendar.${vaultId}`;

/** 'gone': somebody deleted the calendar in Google Calendar. 'hidden': the person said no. */
export type Offer = 'gone' | 'hidden';

export const calendarOf = (prefs: PrefsDoc | undefined, vaultId: string): string | null =>
  prefs?.calendars?.[vaultId]?.v ?? null;

export const offerOf = (prefs: PrefsDoc | undefined, vaultId: string): Offer | null =>
  (prefs?.ui?.[offerKey(vaultId)]?.v as Offer | null | undefined) ?? null;
