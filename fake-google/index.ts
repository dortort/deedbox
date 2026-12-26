import { readFileSync } from 'node:fs';
import { Accounts } from './accounts.ts';
import {
  DEFAULT_APP,
  type Answer,
  type Call,
  type Caller,
  type Media,
  type User,
  signedIn,
} from './call.ts';
import { Calendars } from './calendar.ts';
import calendarDoc from './discovery/calendar.json' with { type: 'json' };
import driveDoc from './discovery/drive.json' with { type: 'json' };
import gmailDoc from './discovery/gmail.json' with { type: 'json' };
import { Drive } from './drive.ts';
import { DriveTree } from './driveTree.ts';
import { ApiError, UnmodelledError } from './errors.ts';
import { Gmail } from './gmail.ts';
import { Pages } from './pages.ts';
import { Api, type Discovery, type JsonObject } from './schema.ts';
import { MAX_IN_ONE, Uploads, parseMultipart } from './upload.ts';

export { UnmodelledError } from './errors.ts';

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
  /** The tags of the build under test. */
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

type Matcher = (r: Request) => boolean;

const APIS = {
  drive: new Api(driveDoc as Discovery),
  calendar: new Api(calendarDoc as Discovery),
  gmail: new Api(gmailDoc),
};
const API_HOSTS = ['www.googleapis.com', 'gmail.googleapis.com', 'oauth2.googleapis.com'];

export const GOOGLE_HOSTS = [
  ...API_HOSTS,
  'accounts.google.com',
  'apis.google.com',
  'calendar.google.com',
  'docs.google.com',
  'drive.google.com',
  'lh3.googleusercontent.com',
];

const DEFAULT_SCOPES = ['drive.file', 'drive.appdata', 'drive.install'];

const stub = (name: string) => readFileSync(new URL(`./stubs/${name}`, import.meta.url), 'utf8');

const PIXEL = Uint8Array.from(
  atob(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==',
  ),
  (c) => c.charCodeAt(0),
);

const wait = (ms: number, signal: AbortSignal) =>
  new Promise<void>((resolve, reject) => {
    const abort = () => {
      clearTimeout(timer);
      reject(signal.reason);
    };
    const timer = setTimeout(() => {
      signal.removeEventListener('abort', abort);
      resolve();
    }, ms);
    signal.addEventListener('abort', abort, { once: true });
    if (signal.aborted) abort();
  });

const unlessAborted = (done: Promise<void>, signal: AbortSignal) =>
  new Promise<void>((resolve, reject) => {
    const abort = () => reject(signal.reason);
    signal.addEventListener('abort', abort, { once: true });
    if (signal.aborted) abort();
    void done.then(resolve);
  });

export class FakeGoogle {
  outbox: SentMail[] = [];
  requests: { method: string; url: string }[] = [];
  #now: () => number;
  #accounts: Accounts;
  #tree: DriveTree;
  #drive: Drive;
  #uploads: Uploads;
  #calendars: Calendars;
  #gmail = new Gmail();
  #pages: Pages;
  #failures: { match: Matcher; response: Response | 'network'; left: number }[] = [];
  #delays: { match: Matcher; ms: number }[] = [];
  #holds: { match: Matcher; released: Promise<void> }[] = [];

  constructor(o: { now?: () => number } = {}) {
    this.#now = o.now ?? Date.now;
    this.#accounts = new Accounts(this.#now);
    this.#tree = new DriveTree(this.#now);
    this.#drive = new Drive(this.#tree, this.#accounts, this.outbox);
    this.#uploads = new Uploads(this.#drive, this.#now);
    this.#calendars = new Calendars(this.#now);
    this.#pages = new Pages(this.#accounts, this.#drive, this.#calendars);
  }

  get files(): ReadonlyMap<string, FakeFile> {
    this.#tree.sweep();
    return this.#tree.items;
  }

  /** The same address always returns the same person. */
  user(
    email: string,
    o: { name?: string; canCreateDrives?: boolean; workspace?: boolean } = {},
  ): FakeUser {
    const address = email.toLowerCase();
    const known = this.#accounts.byEmail(address);
    if (known) return known;
    const workspace = o.workspace ?? o.canCreateDrives ?? false;
    const user: User = {
      email: address,
      name: o.name ?? address.slice(0, address.indexOf('@')),
      permissionId: this.#accounts.idOf(address),
      workspace,
      canCreateDrives: o.canCreateDrives ?? workspace,
    };
    this.#accounts.add(user);
    this.#tree.root(user);
    this.#calendars.addPrimary(user);
    return user;
  }

  #person(u: FakeUser): User {
    const user = this.#accounts.byEmail(u.email);
    if (user) return user;
    throw new UnmodelledError(`${u.email} is not an account of this fake`);
  }

  /** Signs the requests that carry no token of their own. */
  fetchFor(
    u: FakeUser,
    scopes: string[] = DEFAULT_SCOPES,
    app: string = DEFAULT_APP,
  ): typeof fetch {
    const user = this.#person(u);
    return async (input, init) => {
      const request = new Request(input, init);
      if (!request.headers.has('authorization')) {
        const token = this.#accounts.issue(user, app, scopes);
        request.headers.set('authorization', `Bearer ${token}`);
      }
      return this.#fetch(request);
    };
  }

  #fetch(request: Request): Promise<Response> {
    const { signal } = request;
    const aborted = new Promise<never>((_, reject) => {
      if (signal.aborted) reject(signal.reason);
      signal.addEventListener('abort', () => reject(signal.reason), { once: true });
    });
    return Promise.race([aborted, this.handle(request)]);
  }

  /** `app` is another Cloud project than the build under test, with its own grants and tags. */
  token(u: FakeUser, scopes: string[], ttlSeconds?: number, app: string = DEFAULT_APP): string {
    return this.#accounts.issue(this.#person(u), app, scopes, ttlSeconds);
  }

  grant(u: FakeUser, fileIds: string[]): void {
    for (const id of fileIds) this.#drive.grant(this.#person(u), DEFAULT_APP, id);
  }

  /** The calendars that apps made. */
  calendars(u: FakeUser): FakeCalendar[] {
    return this.#calendars.inspect(this.#person(u));
  }

  deliverMail(u: FakeUser, m: FakeMail): void {
    this.#gmail.deliver(this.#person(u), m);
  }

  /** Answers the next `times` matching requests, by default one, without carrying them out. */
  fail(match: Matcher, response: Response | 'network', times = 1): void {
    this.#failures.push({ match, response, left: times });
  }

  /** Holds every matching request back before it is carried out. */
  delay(match: Matcher, ms: number): void {
    this.#delays.push({ match, ms });
  }

  /** Holds every matching request back until the returned function is called. */
  hold(match: Matcher): () => void {
    let release: (() => void) | undefined;
    const released = new Promise<void>((resolve) => (release = resolve));
    this.#holds.push({ match, released });
    return () => release?.();
  }

  expireTokens(u: FakeUser): void {
    this.#accounts.expire(this.#person(u));
  }

  /** Rejects with a TypeError for a lost connection and with UnmodelledError for a request Google has no answer to. */
  async handle(r: Request): Promise<Response> {
    const url = new URL(r.url);
    const preflight = r.method === 'OPTIONS' && API_HOSTS.includes(url.hostname);
    const response = preflight ? new Response(null) : await this.#answer(r, url);
    const headers = new Headers(response.headers);
    headers.set('date', new Date(this.#now()).toUTCString());
    const origin = r.headers.get('origin');
    if (origin !== null && API_HOSTS.includes(url.hostname)) {
      headers.set('access-control-allow-origin', origin);
      headers.set('vary', 'origin');
      headers.set(
        'access-control-expose-headers',
        'content-encoding,content-length,content-range,date,location,range,server,vary',
      );
      const asked = r.headers.get('access-control-request-headers');
      if (preflight) {
        headers.set('access-control-allow-methods', 'DELETE,GET,HEAD,OPTIONS,PATCH,POST,PUT');
        if (asked !== null) headers.set('access-control-allow-headers', asked);
      }
    }
    return new Response(response.body, { status: response.status, headers });
  }

  async #answer(r: Request, url: URL): Promise<Response> {
    this.requests.push({ method: r.method, url: r.url });
    const failure = this.#failures.find((f) => f.left > 0 && f.match(r));
    if (failure) failure.left -= 1;
    const delays = this.#delays.filter((d) => d.match(r));
    const holds = this.#holds.filter((h) => h.match(r));
    const body = new Uint8Array(await r.arrayBuffer());
    for (const { ms } of delays) await wait(ms, r.signal);
    for (const { released } of holds) await unlessAborted(released, r.signal);
    if (failure?.response === 'network') {
      const session = url.searchParams.get('upload_id');
      if (session !== null) this.#uploads.interrupt(session, r.headers, body);
      throw new TypeError('Failed to fetch');
    }
    if (failure) return failure.response.clone();
    this.#tree.sweep();
    try {
      return this.#dispatch(r, url, body);
    } catch (error) {
      if (error instanceof ApiError) return error.response();
      throw error;
    }
  }

  #dispatch(r: Request, url: URL, body: Uint8Array<ArrayBuffer>): Response {
    const { pathname } = url;
    switch (url.hostname) {
      case 'www.googleapis.com':
        if (pathname.startsWith('/upload/drive/v3/')) return this.#upload(r, url, body);
        if (pathname.startsWith('/drive/v3/')) return this.#api('drive', r, url, body);
        if (pathname.startsWith('/calendar/v3/')) return this.#api('calendar', r, url, body);
        break;
      case 'gmail.googleapis.com':
        return this.#api('gmail', r, url, body);
      case 'oauth2.googleapis.com':
        if (pathname === '/revoke' && r.method === 'POST') return this.#revoke(url, body);
        break;
      case 'accounts.google.com':
        if (pathname === '/gsi/client') return this.#script('gsi-client.js');
        if (pathname === '/o/oauth2/v2/auth') return this.#pages.authorise(r, url);
        if (pathname === '/ServiceLogin') return this.#pages.signIn(r, url);
        break;
      case 'apis.google.com':
        if (pathname === '/js/api.js') return this.#script('picker.js');
        break;
      case 'calendar.google.com':
        return this.#pages.calendarPage(r, url);
      case 'docs.google.com':
        if (pathname === '/picker') return this.#pages.picker(url);
        break;
      case 'drive.google.com':
        return this.#pages.drivePage(r, url);
      case 'lh3.googleusercontent.com':
        return new Response(PIXEL, { headers: { 'content-type': 'image/png' } });
    }
    throw new UnmodelledError(`${r.method} ${r.url}`);
  }

  #script(name: string): Response {
    return new Response(stub(name), { headers: { 'content-type': 'text/javascript' } });
  }

  #revoke(url: URL, body: Uint8Array): Response {
    const form = new URLSearchParams(new TextDecoder().decode(body));
    const token = form.get('token') ?? url.searchParams.get('token') ?? '';
    return this.#accounts.revoke(token)
      ? Response.json({})
      : Response.json(
          { error: 'invalid_token', error_description: 'Token expired or revoked' },
          { status: 400 },
        );
  }

  // The JSON APIs

  #caller(r: Request, url: URL, scopes: string[]): Caller {
    const caller = this.#accounts.caller(r, url);
    if (!caller) {
      throw url.pathname.startsWith('/drive/')
        ? new ApiError(
            403,
            'forbidden',
            "Method doesn't allow unregistered callers (callers without established identity).",
          )
        : new ApiError(401, 'required', 'Login Required.', {
            location: 'Authorization',
            locationType: 'header',
          });
    }
    // An API key identifies an app, not a person, so it can only read.
    if (r.method !== 'GET') signedIn(caller);
    if (caller.user && !scopes.some((s) => caller.scopes.has(s))) {
      throw new ApiError(
        403,
        'insufficientPermissions',
        'Request had insufficient authentication scopes.',
      );
    }
    return caller;
  }

  #prepare(
    name: keyof typeof APIS,
    r: Request,
    url: URL,
    path: string,
    readJson: () => string,
  ): { id: string; call: Call } {
    const api = APIS[name];
    const route = api.route(r.method, path);
    api.checkParams(route, url.searchParams);
    const caller = this.#caller(r, url, route.method.scopes);
    const text = readJson();
    let body: JsonObject = {};
    if (text) {
      try {
        body = JSON.parse(text) as JsonObject;
      } catch {
        throw new ApiError(400, 'parseError', 'Parse Error');
      }
      if (!route.method.request) throw new UnmodelledError(`${route.id} takes no body`);
      api.check(route.method.request, body, `${route.id} body`);
    }
    return {
      id: route.id,
      call: { caller, path: route.path, query: url.searchParams, body, headers: r.headers },
    };
  }

  #api(name: keyof typeof APIS, r: Request, url: URL, body: Uint8Array<ArrayBuffer>): Response {
    const path = url.pathname.slice(new URL(APIS[name].doc.base).pathname.length);
    const { id, call } = this.#prepare(name, r, url, path, () => {
      if (body.length === 0) return '';
      const type = r.headers.get('content-type') ?? '';
      if (!type.startsWith('application/json')) {
        throw new ApiError(400, 'badContent', `Invalid content type ${type}`);
      }
      return new TextDecoder().decode(body);
    });
    const service = { drive: this.#drive, calendar: this.#calendars, gmail: this.#gmail }[name];
    return this.#send(name, id, call, service.call(id, call, null));
  }

  #upload(r: Request, url: URL, body: Uint8Array<ArrayBuffer>): Response {
    const session = url.searchParams.get('upload_id');
    if (session !== null) {
      if (r.method !== 'PUT') throw new UnmodelledError(`${r.method} on an upload session`);
      if (r.headers.has('authorization')) this.#accounts.caller(r, url);
      const { method, call, answer } = this.#uploads.put(session, r.headers, body);
      return this.#send('drive', method, call, answer);
    }
    const path = url.pathname.slice('/upload/drive/v3/'.length);
    const type = r.headers.get('content-type') ?? '';
    const mode = url.searchParams.get('uploadType');
    let media: Media | null = null;
    const { id, call } = this.#prepare('drive', r, url, path, () => {
      switch (mode ?? '') {
        case 'resumable':
          return new TextDecoder().decode(body);
        case 'media':
          media = { type: type || 'application/octet-stream', bytes: body };
          return '';
        case 'multipart': {
          const parts = parseMultipart(type, body);
          media = parts.media;
          return parts.json;
        }
        default:
          throw new UnmodelledError(`uploadType=${mode}`);
      }
    });
    if (!APIS.drive.doc.methods[id]?.upload) throw new UnmodelledError(`${id} takes no upload`);
    if (mode === 'resumable') return this.#uploads.start(id, call, url);
    if (body.length > MAX_IN_ONE) throw new ApiError(413, 'uploadTooLarge', 'Upload too large.');
    return this.#send('drive', id, call, this.#drive.call(id, call, media));
  }

  #send(name: keyof typeof APIS, id: string, call: Call, answer: Answer): Response {
    if (answer instanceof Response) return answer;
    if (answer === null) return new Response(null, { status: 204 });
    const api = APIS[name];
    const schema = api.doc.methods[id]?.response;
    if (!schema) throw new UnmodelledError(`${id} has no response`);
    api.check(schema, answer, `${id} response`);
    const fields = call.query.get('fields') ?? Drive.DEFAULT_FIELDS[id];
    return Response.json(
      fields && (name === 'drive' || call.query.has('fields'))
        ? api.select(schema, answer, fields)
        : answer,
    );
  }
}
