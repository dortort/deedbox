import type { Accounts } from './accounts.ts';
import { TOKEN_LIFE } from './accounts.ts';
import type { Calendars } from './calendar.ts';
import { DEFAULT_APP, scopeUrl, type User } from './call.ts';
import type { Drive } from './drive.ts';
import { ANYONE, FOLDER, SHORTCUT, type Item } from './driveTree.ts';
import { UnmodelledError } from './errors.ts';

// Google's own pages: the account and consent popup, the Picker frame, Drive's file page and Calendar.

const escape = (text: string) => text.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

const page = (
  title: string,
  body: string,
  init: { status?: number; headers?: Record<string, string> } = {},
) =>
  new Response(
    `<!doctype html><html lang="en"><meta charset="utf-8">` +
      `<meta name="viewport" content="width=device-width"><title>${escape(title)}</title>` +
      `<body><main><h1>${escape(title)}</h1>${body}</main>`,
    { ...init, headers: { ...init.headers, 'content-type': 'text/html; charset=utf-8' } },
  );

/** JSON inside a script element must not be able to end the element. */
const script = (code: string, ...data: unknown[]) =>
  `<script>(${code})(${data.map((d) => JSON.stringify(d).replaceAll('<', '\\u003c')).join()})</script>`;

const hidden = (query: URLSearchParams) =>
  [...query]
    .map(([k, v]) => `<input type="hidden" name="${escape(k)}" value="${escape(v)}">`)
    .join('');

const scopeName = (scope: string) => scope.slice(scope.lastIndexOf('/') + 1);

const chooser = (users: User[], action: string, query: URLSearchParams) =>
  page(
    'Choose an account',
    `<form action="${action}">${hidden(query)}${users
      .map((u) => `<p><button name="user" value="${u.permissionId}">${escape(u.email)}</button>`)
      .join('')}</form>`,
  );

const signInLink = (url: URL) =>
  `<p><a href="https://accounts.google.com/ServiceLogin?continue=${encodeURIComponent(url.href)}">Sign in</a>`;

interface ShownEvent {
  summary?: string;
  description?: string;
  start: { date?: string; dateTime?: string };
  recurrence?: string[];
  reminders?: { overrides?: { minutes: number }[] };
}

const day = ({ start }: ShownEvent) => (start.date ?? start.dateTime ?? '').slice(0, 10);

const eventRow = (event: ShownEvent) => {
  const rule = /FREQ=(\w+)/.exec(event.recurrence?.[0] ?? '')?.[1];
  const mails = (event.reminders?.overrides ?? []).map(({ minutes }) => minutes);
  const facts = [
    day(event),
    ...(rule ? [`Repeats: ${rule.toLowerCase()}`] : []),
    ...mails.map((n) => (n === 0 ? 'Email on the day' : `Email ${n / 1440} days before`)),
  ];
  return (
    `<li><h3>${escape(event.summary ?? '(No title)')}</h3><p>${facts.join(' · ')}` +
    `<p>${escape(event.description ?? '').replaceAll('\n', '<br>')}`
  );
};

const CALENDAR_STYLE =
  '<style>body{font:16px/1.5 sans-serif;max-width:40rem;margin:2rem auto;padding:0 1rem}' +
  'ul{padding:0;list-style:none}li{margin:1rem 0;padding:0 1rem;border-left:4px solid #1a73e8;overflow-wrap:anywhere}</style>';

export class Pages {
  accounts: Accounts;
  drive: Drive;
  calendars: Calendars;

  constructor(accounts: Accounts, drive: Drive, calendars: Calendars) {
    this.accounts = accounts;
    this.drive = drive;
    this.calendars = calendars;
  }

  // accounts.google.com

  /** Signs the browser in to an account, for people who come to a Drive link first. */
  signIn(request: Request, url: URL): Response {
    const user = this.accounts.byId(url.searchParams.get('user') ?? '');
    if (!user) return chooser(this.accounts.all, url.pathname, url.searchParams);
    const target = new URL(url.searchParams.get('continue') ?? 'https://drive.google.com/');
    if (!target.hostname.endsWith('.google.com')) {
      throw new UnmodelledError(`sign-in that continues to ${target.host}`);
    }
    return new Response(null, {
      status: 302,
      headers: {
        location: target.href,
        'set-cookie': this.accounts.signInCookie(request, user),
      },
    });
  }

  authorise(request: Request, url: URL): Response {
    const query = url.searchParams;
    const prompt = query.get('prompt');
    const finish = (response: Record<string, unknown>, cookie?: string) =>
      page(
        'Signing in',
        script(
          '(m, o) => opener.postMessage(m, o)',
          {
            channel: query.get('channel'),
            response: { ...response, ...(query.get('state') && { state: query.get('state') }) },
          },
          query.get('origin'),
        ),
        cookie ? { headers: { 'set-cookie': cookie } } : {},
      );

    const user = this.#account(request, query, prompt);
    if (!user) {
      if (prompt === 'none') return finish({ error: 'interaction_required' });
      return chooser(this.accounts.all, url.pathname, query);
    }
    const cookie = this.accounts.signInCookie(request, user);
    const wanted = (query.get('scope') ?? '').split(/\s+/).filter(Boolean).map(scopeUrl);
    const consent = this.accounts.consent(user, DEFAULT_APP);
    const missing = prompt === 'consent' ? wanted : wanted.filter((s) => !consent.has(s));
    const decision = query.get('decision');
    if (decision === 'deny') return finish({ error: 'access_denied' }, cookie);
    if (missing.length > 0 && decision !== 'allow') {
      if (prompt === 'none') return finish({ error: 'interaction_required' });
      query.set('user', user.permissionId);
      return this.#consentPage(url.pathname, query, user, missing);
    }
    const ticked = new Set(query.getAll('grant'));
    for (const scope of missing) {
      if (ticked.has(scope)) consent.add(scope);
      else consent.delete(scope);
    }
    const scopes =
      query.get('include_granted_scopes') === 'false'
        ? wanted.filter((s) => consent.has(s))
        : [...consent];
    if (!wanted.some((s) => consent.has(s))) return finish({ error: 'access_denied' }, cookie);
    return finish(
      {
        access_token: this.accounts.issue(user, DEFAULT_APP, scopes),
        token_type: 'Bearer',
        expires_in: TOKEN_LIFE,
        scope: scopes.join(' '),
        authuser: '0',
        prompt: missing.length > 0 ? 'consent' : 'none',
      },
      cookie,
    );
  }

  #account(request: Request, query: URLSearchParams, prompt: string | null): User | null {
    const chosen = this.accounts.byId(query.get('user') ?? '');
    if (chosen) return chosen;
    const here = this.accounts.signedIn(request);
    const hint = query.get('login_hint')?.toLowerCase();
    if (hint) return here.find((u) => u.email === hint) ?? null;
    return prompt !== 'select_account' && here.length === 1 ? here[0]! : null;
  }

  #consentPage(action: string, query: URLSearchParams, user: User, scopes: string[]): Response {
    return page(
      'The app wants access to your Google Account',
      `<p>${escape(user.email)}<form action="${action}">${hidden(query)}${scopes
        .map(
          (s) =>
            `<p><label><input type="checkbox" name="grant" value="${escape(s)}" checked> ${escape(scopeName(s))}</label>`,
        )
        .join('')}<p><button name="decision" value="deny">Cancel</button> ` +
        `<button name="decision" value="allow">Continue</button></form>`,
    );
  }

  // docs.google.com

  picker(url: URL): Response {
    // Measured on the real Picker: 400 file IDs open, 500 answer 400.
    if (url.href.length > 16_384) return page('Error 400', '', { status: 400 });
    const query = url.searchParams;
    const token = query.get('oauth_token') ?? '';
    const user = this.accounts.user(token);
    const post = (response: Record<string, unknown>) =>
      script(
        '(m, o) => parent.postMessage(m, o)',
        { channel: query.get('channel'), response },
        query.get('origin'),
      );
    if (!user)
      return page('Sign in to use the Picker', post({ action: 'loaded' }), { status: 401 });

    if (query.has('cancel')) return page('Closed', post({ action: 'cancel' }));
    const max = Number(query.get('max'));
    const picked = query.getAll('pick');
    const tooMany = max > 0 && picked.length > max;
    if (picked.length > 0 && !tooMany) {
      const app = this.accounts.app(token)!;
      const items = picked.map((id) => this.drive.tree.find(id)!);
      // Without an app ID the real Picker returns the files and grants nothing.
      if (query.get('appId')) for (const { id } of items) this.drive.grant(user, app, id);
      return page(
        'Selected',
        post({ action: 'picked', viewToken: ['all', null, {}], docs: items.map(document) }),
      );
    }
    return this.#pickerList(
      url,
      user,
      tooMany ? `<p role="alert">Select at most ${max}` : '',
      post,
    );
  }

  #pickerList(
    url: URL,
    user: User,
    message: string,
    post: (response: Record<string, unknown>) => string,
  ): Response {
    const query = new URLSearchParams(url.searchParams);
    query.delete('pick');
    const views = JSON.parse(query.get('views') ?? '[]') as View[];
    const index = Number(query.get('view') ?? 0);
    const view = views[index] ?? { id: 'all' };
    const link = (label: string, change: Record<string, string>) => {
      const next = new URLSearchParams(query);
      for (const [k, v] of Object.entries(change)) next.set(k, v);
      return `<a href="${url.pathname}?${escape(next.toString())}">${escape(label)}</a>`;
    };
    const kind = query.get('multi') === 'true' ? 'checkbox' : 'radio';
    const types = query.get('types')?.split(',').filter(Boolean) ?? [];
    const rows = this.#offered(view, user, query.get('folder')).map((item) => {
      const folder = item.mimeType === FOLDER;
      const name = this.drive.tree.drives.get(item.id)?.name ?? item.name;
      const open = folder && !view.fileIds ? ` ${link(`Open ${name}`, { folder: item.id })}` : '';
      const pickable = folder
        ? view.selectFolders === true || view.id === 'folders'
        : types.length === 0 || types.includes(item.mimeType);
      return pickable
        ? `<li><label><input type="${kind}" name="pick" value="${item.id}"> ${escape(name)}</label>${open}`
        : `<li>${open || escape(name)}`;
    });
    const tabs = views.map((v, i) =>
      link(v.label ?? `View ${i + 1}`, { view: String(i), folder: '' }),
    );
    return page(
      query.get('title') || 'Select a file',
      message +
        `<nav>${views.length > 1 ? tabs.join(' ') : ''}</nav>` +
        `<form action="${url.pathname}">${hidden(query)}` +
        `<ul>${rows.join('')}</ul>${rows.length === 0 ? '<p>No documents.' : ''}` +
        `<p><button name="cancel" value="1">Cancel</button> <button>Select</button></form>` +
        post({ action: 'loaded' }),
    );
  }

  #offered(view: View, user: User, folder: string | null): Item[] {
    const { tree } = this.drive;
    const items = [...tree.items.values()].filter(
      (item) => item.space === 'drive' && !item.trashed && tree.access(item).has(user.permissionId),
    );
    const types = view.mimeTypes?.split(',') ?? VIEW_TYPES[view.id];
    const suits = (item: Item) => {
      if (view.mine === true && item.owner !== user.permissionId) return false;
      if (item.mimeType === FOLDER) return view.folders === true || view.id === 'folders';
      if (view.id === 'folders') return false;
      return !types || types.some((t) => item.mimeType.startsWith(t));
    };
    if (view.fileIds) {
      const ids = view.fileIds.split(',').map((id) => id.trim());
      const reachable = ids.flatMap((id) => {
        const item = tree.find(id);
        return item && item.kind !== 'root' && tree.access(item).has(user.permissionId)
          ? [item]
          : [];
      });
      return reachable.filter(suits);
    }
    const parent = folder || view.parent;
    if (parent) {
      const id = parent === 'root' ? tree.root(user).id : parent;
      return items.filter((item) => item.parent?.id === id && suits(item));
    }
    if (view.drives === true) {
      return [...tree.drives.values()]
        .map((d) => d.root)
        .filter((root) => root.grants.has(user.permissionId));
    }
    if (view.folders !== true && view.id !== 'folders') return items.filter(suits);
    // The top of My Drive, and what others shared.
    return items.filter(
      (item) =>
        suits(item) &&
        item.driveId === null &&
        (item.parent === tree.root(user) || !item.parent || !tree.reach(user, item.parent)),
    );
  }

  // calendar.google.com

  /** The calendars that apps have made, as a list of what is in them. */
  calendarPage(request: Request, url: URL): Response {
    if (url.pathname !== '/') throw new UnmodelledError(`the page ${url.href}`);
    const user = this.accounts.signedIn(request)[0];
    if (!user) return page('Google Calendar', signInLink(url));
    const calendars = this.calendars.inspect(user).map(({ summary, events }) => {
      const rows = events
        .map(({ body }) => body as unknown as ShownEvent)
        .toSorted((a, b) => (day(a) < day(b) ? -1 : 1))
        .map(eventRow);
      return `<section><h2>${escape(summary)}</h2><ul>${rows.join('')}</ul></section>`;
    });
    return page(
      'Google Calendar',
      `${CALENDAR_STYLE}<p>${escape(user.email)}${calendars.join('') || '<p>No other calendars.'}`,
    );
  }

  // drive.google.com

  drivePage(request: Request, url: URL): Response {
    const { tree } = this.drive;
    const user = this.accounts.signedIn(request)[0] ?? null;
    const download = url.pathname === '/uc';
    const id = download
      ? url.searchParams.get('id')
      : /^\/(?:file\/d|drive\/folders)\/([^/]+)/.exec(url.pathname)?.[1];
    if (!id) throw new UnmodelledError(`the page ${url.href}`);
    const item = tree.find(id);
    if (!item || item.space !== 'drive') {
      return page('Page not found', '<p>The file you have requested does not exist.', {
        status: 404,
      });
    }
    const account = user ? `<p>Signed in as ${escape(user.email)}` : signInLink(url);
    const reach = tree.reach(user, item);
    if (!reach || reach.metadataOnly) return page('You need access', account, { status: 403 });
    if (user) item.openedBy.add(user.permissionId);
    if (download) {
      if (!item.binary) throw new UnmodelledError(`download of ${item.mimeType}`);
      const name = encodeURIComponent(item.name);
      return new Response(item.content, {
        headers: {
          'content-type': item.mimeType,
          'content-disposition': `attachment; filename*=UTF-8''${name}`,
        },
      });
    }
    const body = item.binary
      ? `<p>${item.content.length} bytes<p><a href="/uc?id=${id}&amp;export=download">Download</a>`
      : `<ul>${[...tree.items.values()]
          .filter((child) => child.parent === item && !child.trashed && tree.reach(user, child))
          .map((child) => `<li>${escape(child.name)}`)
          .join('')}</ul>`;
    const link = tree.access(item).has(ANYONE) ? '<p>Anyone with the link' : '';
    return page(item.name, body + link + account);
  }
}

interface View {
  id: string;
  label?: string;
  fileIds?: string;
  parent?: string;
  mimeTypes?: string;
  folders?: boolean;
  selectFolders?: boolean;
  drives?: boolean;
  mine?: boolean;
}

const VIEW_TYPES: Record<string, string[]> = {
  'docs-images': ['image/'],
  pdfs: ['application/pdf'],
};

const document = (item: Item) => ({
  id: item.id,
  serviceId: 'docs',
  mimeType: item.mimeType,
  name: item.name,
  type: item.mimeType === FOLDER ? 'folder' : item.mimeType === SHORTCUT ? 'shortcut' : 'file',
  lastEditedUtc: item.modified,
  url: `https://drive.google.com/${item.mimeType === FOLDER ? 'drive/folders/' : 'file/d/'}${item.id}`,
  ...(item.parent && { parentId: item.parent.id }),
});
