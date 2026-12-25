import type { Address, FieldValue, Money, Repeat, Share } from '@deedbox/registry/fields.ts';
import type { Json } from '../core/json.ts';
import type { Suggestion } from '../pipeline/types.ts';
import type { FileDest } from './ops/files.ts';

export type { Address, FieldValue, Money, Repeat, Share };

export const PAGE_MIME = 'application/vnd.deedbox.page+json';

export interface Register<T = Json> {
  v: T | null;
  t: string;
  by: string;
  del?: true;
  src?: string;
  sensitive?: true;
  e?: Sealed;
}

/** Key ID, IV and ciphertext, base64url. */
export interface Sealed {
  k: string;
  n: string;
  c: string;
}

export interface LocksConfig {
  v: 1;
  kid: string;
  pass: { iter: number; salt: string; iv: string; wrapped: string };
  recovery: { salt: string; iv: string; wrapped: string };
  previous?: Record<string, { iv: string; wrapped: string; retiredAt: string }>;
  /** Turned off. The keys stay for values that a device without a connection sends later. */
  off?: true;
}

export interface VaultDoc {
  schema: 1;
  kind: 'vault';
  id: string;
  createdAt: string;
  mode: 'my-drive' | 'shared-drive';
  /** File IDs of the other household documents, `activity` being the one of the founder. */
  documents?: Partial<Record<'access' | 'links' | 'score' | 'activity', string>>;
  name: Register<string>;
  folders: Record<string, Register<string>>;
  order: Record<string, Register<number>>;
  onboarding: Record<string, Register<string>>;
  dismissed: Record<string, Register<true>>;
  locks?: Register<LocksConfig>;
  /** Files whose older versions must go, by file ID, with the time from which that counts. */
  sealing?: Record<string, Register<string>>;
  /** The key that each member has unlocked last, by member ID. */
  unlocked?: Record<string, Register<string>>;
}

export interface PageDoc {
  schema: 1;
  kind: 'page';
  id: string;
  createdAt: string;
  type: Register<string>;
  title: Register<string>;
  archived: Register<boolean>;
  notes: Register<string>;
  fields: Record<string, Register<FieldValue>>;
  connections: Record<string, Register<{ auto: boolean; label?: string }>>;
  reminders: Record<string, Register<Reminder>>;
  reminderState: Record<string, Register<ReminderState>>;
  files: Record<string, Register<FileEntry>>;
  /** Files and folders of this page, or the page folder itself, that their owner should trash. */
  removed: Record<string, Register<true>>;
  folders: Record<string, Register<{ slot?: string; accountId?: string }>>;
  order: Record<string, Register<number>>;
  accounts: Record<string, Register<ServiceAccount>>;
  accountNumbers: Record<string, Register<string>>;
}

export interface Reminder {
  title: string;
  due: string;
  notify: ('P0D' | 'P7D')[];
  repeat: Repeat;
  notes: string;
  auto: string | null;
}

export interface ReminderState {
  doneThrough: string | null;
  muted: boolean;
}

export interface FileEntry {
  docType: string | null;
  summary: string | null;
  keywords: string[];
  extracted: Record<string, FieldValue>;
  addedBy: string;
  addedAt: string;
  source: string;
  linkedFrom?: string;
  shortcutId?: string;
}

export interface ServiceAccount {
  name: string;
  serviceType: string;
  folderId: string | null;
  notes: string;
  /**
   * The bill that it was made from, until somebody edits it. Two devices can each make one for the
   * same account, and only such accounts are joined without asking.
   */
  from?: string;
  /** Somebody wanted it beside one that would fit, so it is never joined. */
  isApart?: true;
}

export interface AccessDoc {
  schema: 1;
  kind: 'access';
  members: Record<string, Register<Member>>;
}

export interface Member {
  email: string;
  name: string;
  pageId: string | null;
  role: 'owner' | 'full' | 'partial' | 'legacy';
  scope: ScopeItem[];
  grants: { itemId: string; permissionId: string }[];
  manifestId: string | null;
  invitedAt: string;
  expiresAt: string | null;
  enforcedBy: 'drive' | 'app' | null;
  legacy?: { waitMonths: number | null; confirmedAt: string | null; kitPrintedAt: string | null };
}

export type ScopeItem = {
  kind: 'category' | 'page' | 'file';
  id: string;
  access: 'view' | 'edit';
};

export interface ManifestDoc {
  schema: 1;
  kind: 'manifest';
  vaultId: string;
  vaultName: Register<string>;
  memberId: string;
  role: Register<Member['role']>;
  locked: Register<boolean>;
  items: Record<string, Register<{ kind: string; pageId: string | null }>>;
}

export interface LinksDoc {
  schema: 1;
  kind: 'links';
  links: Record<string, Register<ShareLink>>;
}

export interface ShareLink {
  sourceFileId: string;
  name: string;
  copyFileId: string;
  permissionId: string;
  url: string;
  recipient: string | null;
  passphrase: boolean;
  createdAt: string;
  createdBy: string;
  expiresAt: string;
  enforcedBy: 'drive' | 'app';
  status: 'active' | 'pendingDelete' | 'ended';
}

export interface ScoreDoc {
  schema: 1;
  kind: 'score';
  snapshots: Record<string, Register<{ score: number; areas: Record<string, number> }>>;
}

export interface ExtractionDoc {
  schema: 1;
  kind: 'extraction';
  fileId: string;
  status: Register<'reading' | 'ready' | 'failed'>;
  error?: Register<string>;
  suggestion: Register<Suggestion>;
  accepted?: Register<AcceptPlan>;
}

export interface AcceptPlan {
  page: { id: string; create: { type: string; title: string; itemIds: PageItemIds } | null };
  dest: FileDest;
  name: string;
  docType: string | null;
  summary: string | null;
  keywords: string[];
  fields: Suggestion['fields'];
  reminders: Suggestion['reminders'];
  connections: string[];
  /** A contact to make for the company on the document, and to connect. */
  company?: { id: string; name: string; itemIds: PageItemIds };
  /** The service account that a bill goes to. Its number and service are among `fields`. */
  account?: {
    id: string;
    /** `isApart` when somebody wants one more beside an account that would fit. */
    create: { name: string; folderId: string; isApart?: true } | null;
    serviceType: string;
  };
  /** The record the document moves away from, where the details it filled in go. */
  leave?: string;
}

export interface PageItemIds {
  folder: string;
  record: string;
}

export interface ActivityEvent {
  id: string;
  t: string;
  by: string;
  type: string;
  page?: string;
  file?: string;
  title?: string;
  created?: string[];
  data?: Record<string, Json>;
}

/** A map is missing until something is written to it. */
export interface PrefsDoc {
  schema: 1;
  kind: 'prefs';
  vaults?: Record<
    string,
    Register<{ name: string; role: 'owner' | 'full' | 'partial'; lastOpenedAt: string }>
  >;
  recents?: Record<string, Register<{ vaultId: string; kind: 'page' | 'file' }>>;
  ui?: Record<string, Register>;
  calendars?: Record<string, Register<string>>;
  /** By household and Gmail account, `<vault ID>/<address>`, because rules differ between homes. */
  gmail?: Record<string, Register<GmailSettings>>;
  /** The same keys. Apart, so that an import on one device never undoes new rules from another. */
  gmailRuns?: Record<string, Register<GmailRun>>;
}

export interface GmailSettings {
  lookBack:
    { mode: 'years'; years: 1 | 2 } | { mode: 'range'; from: string; to: string } | { mode: 'new' };
  list: { mode: 'allow' | 'block'; senders: string[] };
  /** What follows the plus sign in the email-in address. */
  suffix: string;
  /** Where 'new' begins. */
  since: string;
  /** Another one with each change that calls for a second look at older mail. */
  version: string;
}

/** How far the last import came, and what it found. */
export interface GmailRun {
  /** The rules it followed. With others, `seenTo` and `seen` say nothing. */
  version: string;
  /** When the newest mail arrived that was looked at. */
  seenTo: number | null;
  /** The mails of the last weeks before that which were looked at. */
  seen: string[];
  at: string;
  /** Mails it did not get to. */
  left: number;
  /** Why it stopped before the end, if it could tell. */
  stopped: 'expired' | 'refused' | 'offline' | 'busy' | 'full' | 'failed' | null;
  mails: GmailMail[];
}

export interface GmailMail {
  id: string;
  from: string;
  subject: string;
  at: string;
  files: {
    name: string;
    outcome: 'added' | 'known' | 'not-pdf' | 'unreadable';
    fileId?: string;
  }[];
}
