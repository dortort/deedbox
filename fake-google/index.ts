export interface FakeUser {
  email: string;
  permissionId: string;
  workspace: boolean;
  canCreateDrives: boolean;
}

export interface FakeFile {
  id: string;
  name: string;
  mimeType: string;
  parents: string[];
  appProperties: Record<string, string>;
  /** permissionId of the owner, or null in a shared drive. */
  owner: string | null;
  driveId: string | null;
  space: 'drive' | 'appDataFolder';
  trashed: boolean;
  headRevisionId: string | null;
  content: Uint8Array<ArrayBuffer>;
}

export interface SentMail {
  to: string;
  fileId: string;
  message: string | null;
}

export interface FakeEvent {
  id: string;
  /** The event resource as the client sent it, without `id` and `status`, with later patches merged in. */
  body: Record<string, unknown>;
}

export interface FakeCalendar {
  id: string;
  summary: string;
  timeZone: string;
  events: FakeEvent[];
}

export interface FakeMail {
  id: string;
  from: string;
  /** Default: the address of the account. */
  to?: string;
  subject: string;
  date: string;
  /** Default: INBOX. */
  labels?: string[];
  attachments: { filename: string; mimeType: string; data: Uint8Array<ArrayBuffer> }[];
}

export class FakeGoogle {
  files: ReadonlyMap<string, FakeFile> = new Map();
  outbox: SentMail[] = [];
  requests: { method: string; url: string }[] = [];

  constructor(o?: { now?: () => number }) {
    throw new Error('not implemented');
  }

  user(
    email: string,
    o?: { name?: string; canCreateDrives?: boolean; workspace?: boolean },
  ): FakeUser {
    throw new Error('not implemented');
  }

  handle(r: Request): Promise<Response> {
    throw new Error('not implemented');
  }

  fetchFor(u: FakeUser, scopes?: string[]): typeof fetch {
    throw new Error('not implemented');
  }

  token(u: FakeUser, scopes: string[], ttlSeconds?: number): string {
    throw new Error('not implemented');
  }

  grant(u: FakeUser, fileIds: string[]): void {
    throw new Error('not implemented');
  }

  calendars(u: FakeUser): FakeCalendar[] {
    throw new Error('not implemented');
  }

  deliverMail(u: FakeUser, m: FakeMail): void {
    throw new Error('not implemented');
  }

  fail(match: (r: Request) => boolean, response: Response | 'network', times?: number): void {
    throw new Error('not implemented');
  }

  delay(match: (r: Request) => boolean, ms: number): void {
    throw new Error('not implemented');
  }

  expireTokens(u: FakeUser): void {
    throw new Error('not implemented');
  }
}
