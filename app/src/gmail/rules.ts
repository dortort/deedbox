import type { App } from '../app.ts';
import { addMonths, today } from '../core/dates.ts';
import { randomBytes } from '../core/crypto.ts';
import type { Json } from '../core/json.ts';
import { uuid } from '../core/ids.ts';
import { endGmailSession } from '../google/gmailSessions.ts';
import type { GmailRun, GmailSettings, PrefsDoc } from '../vault/formats.ts';
import { prefsOf } from '../vault/privateStore.ts';

export type Rules = Pick<GmailSettings, 'lookBack' | 'list'>;

export interface GmailAccount {
  email: string;
  settings: GmailSettings;
  run: GmailRun | null;
}

/** Without letters and digits that look alike, because people copy it by hand into a scanner. */
const LETTERS = 'abcdefghijkmnpqrstuvwxyz23456789';

const keyOf = (vaultId: string, email: string) => `${vaultId}/${email}`;

function newSuffix(): string {
  const random = Array.from(randomBytes(8), (byte) => LETTERS[byte % LETTERS.length]);
  return `deedbox-${random.join('')}`;
}

/** The Gmail accounts that this person imports from into one household, in the order of the names. */
export function accountsOf(prefs: PrefsDoc | undefined, vaultId: string): GmailAccount[] {
  const prefix = keyOf(vaultId, '');
  return Object.entries(prefs?.gmail ?? {})
    .flatMap(([key, { v: settings }]) => {
      if (!settings || !key.startsWith(prefix)) return [];
      const run = prefs?.gmailRuns?.[key]?.v ?? null;
      return [{ email: key.slice(prefix.length), settings, run }];
    })
    .toSorted((a, b) => (a.email < b.email ? -1 : 1));
}

/** Mail to it arrives in the same mailbox, because Gmail ignores the plus sign and what follows. */
export function aliasOf(email: string, { suffix }: Pick<GmailSettings, 'suffix'>): string {
  const at = email.lastIndexOf('@');
  return `${email.slice(0, at)}+${suffix}${email.slice(at)}`;
}

/** Adds an account or gives it other rules, after which older mail is looked at again. */
export function saveRules(app: App, vaultId: string, email: string, rules: Rules): Promise<void> {
  return prefsOf(app).edit((e, prefs) => {
    const key = keyOf(vaultId, email);
    const before = prefs?.gmail?.[key]?.v;
    const goesOn = before?.lookBack.mode === 'new' && rules.lookBack.mode === 'new';
    const now = new Date(app.clock.now() + app.http.serverOffset()).toISOString();
    const settings: GmailSettings = {
      ...rules,
      suffix: before?.suffix ?? newSuffix(),
      since: goesOn ? before.since : now,
      version: uuid(),
    };
    e.set(['gmail', key], settings as unknown as Json);
  });
}

/** Mail to the address of before is then no longer imported because of where it was sent. */
export function changeSuffix(app: App, vaultId: string, email: string): Promise<void> {
  return prefsOf(app).edit((e, prefs) => {
    const key = keyOf(vaultId, email);
    const settings = prefs?.gmail?.[key]?.v;
    if (settings) e.set(['gmail', key], { ...settings, suffix: newSuffix() });
  });
}

export async function removeAccount(app: App, vaultId: string, email: string): Promise<void> {
  const prefs = prefsOf(app);
  await prefs.edit((e, now) => {
    const key = keyOf(vaultId, email);
    for (const map of ['gmail', 'gmailRuns'] as const) if (now?.[map]?.[key]) e.del([map, key]);
  });
  // Another household may still import from it.
  const isUsed = Object.entries(prefs.value.peek()?.gmail ?? {}).some(
    ([key, { v }]) => v && key.endsWith(`/${email}`),
  );
  if (!isUsed) endGmailSession(app, email);
}

export function saveRun(app: App, vaultId: string, email: string, run: GmailRun): Promise<void> {
  return prefsOf(app).edit((e, prefs) => {
    const key = keyOf(vaultId, email);
    // It may have been removed, or given other rules, while the import was under way.
    if (prefs?.gmail?.[key]?.v?.version !== run.version) return;
    e.set(['gmailRuns', key], run as unknown as Json);
  });
}

/** Midnight at the beginning of a day, in this device's time zone. */
function startOf(date: string, days = 0): number {
  const [year = 0, month = 1, day = 1] = date.split('-').map(Number);
  return new Date(year, month - 1, day + days).getTime();
}

/** The time the rules cover, in ms. Without an end it goes on. */
export function periodOf(
  { lookBack, since }: Pick<GmailSettings, 'lookBack' | 'since'>,
  now: number,
): { after: number; before: number | null } {
  switch (lookBack.mode) {
    case 'years':
      return { after: startOf(addMonths(today(now), -12 * lookBack.years)), before: null };
    case 'range':
      return { after: startOf(lookBack.from), before: startOf(lookBack.to, 1) };
    case 'new':
      return { after: Date.parse(since), before: null };
  }
}
