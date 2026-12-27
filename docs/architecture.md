# Architecture

How Deedbox is built. Reasons are in [decisions](decisions/README.md). This file is the contract between the parts: where the code differs, this file wins.

Conventions in this document: "must" is a contract other modules rely on. TypeScript blocks are the exact exported names. M0 to M6 say when a part was built: foundation (M0), records and files (M2), Inbox and reading (M3), reminders, activity, score and summary (M4), sharing (M5), other ways in and hardening (M6). There is no M1.

## 1. System

| Part | Path | Role |
|---|---|---|
| App | `app/` | The PWA served at `/app/`. All product behaviour. |
| Site | `site/` | Homepage, docs, privacy, security, changelog, `/unlock/`. |
| Registry | `registry/` | Record types, document types, readiness rules, institutions, validators. Data plus pure functions. |
| Extension | `extension/` | Captures from the browser and hands bytes to the app. It has a build of its own and shares the components and tokens of `app/src/ui`. |
| Fake Google | `fake-google/` | One HTTP fake used by Vitest and Playwright. Never shipped. |
| End-to-end tests | `e2e/` | Playwright against the built `dist/`. |
| Scripts | `scripts/` | CSP, vendor assets, model fetch, commit, import and name checks, release. |

The browser talks to Google APIs and, if enabled, one AI provider. The publisher receives nothing but requests for static files.

## 2. Conventions

- ES modules, TypeScript strict plus `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`, `verbatimModuleSyntax`, `erasableSyntaxOnly`, `allowImportingTsExtensions`. Relative imports carry their `.ts` or `.tsx` extension, because Node runs `scripts/`, `fake-google/` and `registry/` directly. Workspace packages import each other by name: `@deedbox/registry`, `@deedbox/registry/fields.ts`, `@deedbox/fake-google`, `@deedbox/app/test/seed.ts`.
- Logic lives in `.ts` files without DOM access and takes `fetch`, clock, storage and locks as parameters. Components live in `.tsx`.
- Unit tests sit beside the code as `*.test.ts`, integration tests as `*.int.test.ts`, end-to-end tests in `e2e/specs/<feature>/*.spec.ts`.
- Dates without a time are `YYYY-MM-DD` strings. Instants are ISO 8601 UTC with milliseconds, so string order is time order.
- IDs: page, reminder, account, link, chat and event IDs are `crypto.randomUUID()`. Drive items use Drive IDs, pre-generated with `files.generateIds` (not for app-data files, which use `space=appDataFolder` generation).
- Member ID is the person's Drive `permissionId` (`about.get` gives one's own, `permissions.create` returns the invitee's). `by` is a member ID, or `pipeline` for values the document pipeline proposed.
- Imports: a feature may import `core`, `google`, `store`, `sync`, `vault`, `ui`, `shell` and other shared directories. A feature must not import another feature. Shared directories must not import features. `scripts/check-imports.ts` enforces this in lint.
- Banned by lint outside the named helper: `new Worker(`, `innerHTML`, `dangerouslySetInnerHTML`, `fetch(` outside `google/http.ts`, `vault/content.ts`, `ai/`, asset loaders such as `pdf/fonts.ts`, and string `style` props.
- Interface words: Deedbox, Filing suggestions, Share links, Family summary, Readiness score, Ask. `scripts/check-names.ts` fails on other products' feature names in `app`, `site`, `registry`, `extension` and `docs`. It compares hashes of one- and two-word sequences, so the names are not in the repository.
- A write whose result other clients depend on (a new folder ID, a new field key) must be settled before it is acted on: `await docs.settled(fileId)`, then read the winning value.

## 3. Module map of `app/src`

| Path | Contents | First built |
|---|---|---|
| `main.ts` | Frame check, CSP narrowing, `?state=` parsing, then dynamic import of `boot.ts` | M0 |
| `boot.ts` | Creates `App`, opens the cache, mounts the shell, starts sync and jobs | M0 |
| `config.ts` | `config` | M0 |
| `feature.ts`, `features.ts` | Registration contract; glob loader | M0 |
| `core/` | `dates.ts`, `ids.ts`, `json.ts` (canonical JSON), `crypto.ts`, `locks.ts`, `limit.ts`, `errors.ts`, `online.ts` (what the browser says about its connection), `spawnWorker.ts`, `reusable.ts` (keeps a tool that is slow to start, and ends it when idle), `testing.ts` (test clock and locks); `dbx.ts` (M5), `idle.ts` (`onIdle(ms, fn)`: tells each time nobody has touched the page for that long, also after a sleep that held timers back; M6) | M0 |
| `i18n/` | `t`, plural and Intl helpers, pseudo-locale | M0 |
| `google/` | `script.ts`, `gis.ts`, `auth.ts`, `http.ts`, `drive.ts`, `upload.ts`, `picker.ts`; `calendar.ts` (M2), `gmail.ts`, `gmailSessions.ts` (M6) | M0 |
| `store/` | `db.ts`, `cacheKey.ts`, `cache.ts` | M0 |
| `sync/` | `registers.ts`, `converge.ts` (the save loop of documents and logs), `items.ts`, `wake.ts`, `docs.ts`, `feed.ts`, `log.ts`, `migrate.ts`, `testing.ts` (Drive and cache in memory) | M0 |
| `lock/` | `appLock.ts`, `passkeys.ts`, `LockScreen.tsx` | M6 |
| `vault/` | `formats.ts`, `tags.ts`, `bootstrap.ts`, `open.ts`, `model.ts`, `history.ts` (M2), `content.ts`, `privateStore.ts`, `fieldLock.ts`, `missing.ts` (the types of documents that a record has, and the expected ones it lacks), `rights.ts` (`canAddTo(v, category)`; `openPages(v)`, the records a person can add files to), `ops/{pages,files,accounts,connections}.ts`; `ops/{connectionsMatch,connectionsRepair,dismiss}.ts` (M2) | M0 |
| `jobs/` | `runner.ts` | M0 |
| `ui/` | `tokens.css`, base components | M0 |
| `shell/` | Frame, router, `Crumb.tsx` (the link above a heading), dialogs, toasts, sign-in, create household | M0 |
| `ai/types.ts`, `pipeline/types.ts` | Contracts for M3 | M0 |
| `checks/` | Probe contract and runner; probes sit beside the code they check as `*.probe.ts` | M2 |
| `uploads/` | Upload queue; `dest.ts` (M6) | M2 |
| `preview/` | `<Preview>` and `loadPdf()` | M2 |
| `vcard/` | Reads vCard 2.1, 3.0 and 4.0, writes 3.0 | M2 |
| `household/` | `access.ts` (M5), `delete.ts`, `rename.ts` | M2 |
| `forms/` | Field input and display for every registry field kind | M2 |
| `search/` | Index and query | M2 |
| `offline/` | Automatic caching, eviction, `OfflineMark` | M2 |
| `pipeline/`, `suggest/`, `ai/`, `markdown/`, `pdf/` | Reading, local suggestions, providers, rendering | M3 |
| `ask/` | `loop.ts`, `tools.ts`, `prompt.ts`, `hidden.ts`, `cover.ts`, `chat.ts`; the screens are `features/ask/` | M3 |
| `activity/` | `merge.ts` (derived entries, grouping), `reader.ts` (logs and their archives), `household.ts`, `views.ts` (private view history), `visits.ts` (follows what is opened), `names.ts` (the names an entry may show, none from Passwords) | M4 |
| `inbox/` | `read.ts` (reads what waits), `extraction.ts` (what was read, shared by the household), `review.ts` and `plan.ts` (from a suggestion to what will be saved), `accept.ts` (saves it, also after an interruption), `account.ts` (the service account of a bill), `bulk.ts` (many at once), `replace.ts` (a new scan of a filed document), `rights.ts`; the screens are `features/inbox/` | M3 |
| `reminders/` | `auto.ts` rules (M3), `schedule.ts` due dates, `open.ts` what a record still reminds of, `autoJob.ts` automatic reminders, Calendar mirror | M3, M4 |
| `gmail/` | `match.ts` whose mail is wanted, `query.ts`, `parts.ts` PDFs of a mail, `rules.ts` accounts and email-in addresses, `import.ts`; the screens are `features/gmail/` | M6 |
| `score/`, `summary/`, `export/` | Score, Family summary, ZIP | M4 |
| `sharing/` | Scopes, manifests, permissions, roster, members, links | M5 |
| `legacy/` | `designee.ts` (who is named, and what was agreed), `kit.ts` and `kit/` (the PDF to print); the screens are `features/legacy/` | M6 |
| `scan/` | `scanner.ts` (the worker that finds a page in a photo and straightens it), `assemble.ts` (one PDF of the pages), `draft.ts` (the pages of a household's unfinished scan) | M6 |
| `features/<name>/` | Screens and registration | M2 to M6 |

A file that several features rely on is a foundation file. A change to one goes with its test into a commit of its own, scoped `foundation` (`feat(foundation): ...`), so that work going on beside it can pick it up.

## 4. Feature registration

```ts
// app/src/feature.ts
export interface Feature {
  id: string;                                   // equals the folder name
  routes?: RouteDef[];
  nav?: NavEntry[];
  commands?: CommandDef[];
  jobs?: JobDef[];
  panels?: PanelDef[];
  actions?: ActionDef[];
  activity?: Record<string, (e: ActivityEvent, v: OpenVault) => string>;
  start?: (app: App) => () => void;             // runs in every tab after boot; the returned function runs at sign-out
}
export function defineFeature(f: Feature): Feature;

export interface RouteDef {
  path: string;                                 // '/p/:pageId'
  title: () => string;
  load: () => Promise<{ default: ComponentType<{ params: Record<string, string>; query: URLSearchParams }> }>;
  needs?: 'vault' | 'full' | 'none';            // default 'vault'
}
export interface NavEntry { id: string; title: () => string; icon: IconName; href: string; order: number; when?: (v: OpenVault) => boolean; badge?: (v: OpenVault) => number }
export interface CommandDef { id: string; title: (query: string) => string; keywords?: string; when?: (query: string) => boolean; run: (query: string) => void | Promise<void> }
export interface JobDef {
  id: string;
  on: ('open' | 'change')[];                    // 'change': 3 s after the last model change
  after?: string[];                             // job IDs that must finish first; an unknown ID is ignored
  needs?: 'full' | 'any';                       // default 'full'
  run: (v: OpenVault, signal: AbortSignal) => Promise<void>;
}
export interface SlotProps {
  'home.tab': { vault: OpenVault };
  'home.card': { vault: OpenVault };
  'page.section': { vault: OpenVault; page: Page };
  'settings.section': { vault: OpenVault | null };
  'add.source': { vault: OpenVault; dest: FileDest; onDone: () => void };
  'banner': { vault: OpenVault | null };
}
export type PanelDef = { [S in keyof SlotProps]: {
  slot: S; id: string; order: number; title: () => string;
  when?: (p: SlotProps[S]) => boolean;
  badge?: (p: SlotProps[S]) => number;         // shown on a tab, unless it is 0
  load: () => Promise<{ default: ComponentType<SlotProps[S]> }>;
} }[keyof SlotProps];
export interface ActionTargets {
  'page': { vault: OpenVault; page: Page };
  'file': { vault: OpenVault; file: VaultFile; page: Page | null };
  'account': { vault: OpenVault | null };
}
export type ActionDef = { [T in keyof ActionTargets]: {
  target: T; id: string; order: number; title: () => string; icon: IconName; danger?: true;
  when?: (p: ActionTargets[T]) => boolean;
  run: (p: ActionTargets[T]) => void | Promise<void>;
} }[keyof ActionTargets];
```

`features.ts` runs `import.meta.glob('./features/*/feature.ts', { eager: true, import: 'default' })` and exports `features`, `panelsFor(slot, props)` and `actionsFor(target, props)`, sorted by `order` then `id`. Duplicate IDs or paths throw at start, and a unit test loads the real set. `feature.ts` files must stay light: screens and heavy modules load through `import()`. Home is the exception: it is part of the shell, because everybody starts there and lazy chunks are not cached during a first visit.

`start` is for behaviour that belongs to a tab, not to a screen or a vault job: the palette shortcut, recents and view history from the `route` signal, service-worker updates, the window drop handler and idle locks. It must read `app.vault` as a signal, since no vault may be open yet.

`features/search` owns the whole command palette: its `start` binds Cmd/Ctrl+K, and the palette and `/search` are one component that lists recents, live results and `commands` from every feature. The shell has no palette code. A command shows while `when` allows it and every word typed begins a word of its title or keywords, so a title that repeats the query always shows. It runs after the palette has closed.

Home puts each 'home.card' panel in a card with the panel's title as its heading, and each 'home.tab' panel under a tab with its title. A panel renders its content only. The chosen tab is in the address, as `/?tab=<panel ID>`. A partial member has no tabs; Home lists the files that were shared without their record instead.

Order values: multiples of 100. Home tabs: Inbox 100, Files 200, Reminders 300, Activity 400. Settings sections: Household 100, Export 150, Appearance 200, Calendar reminders 300, Locked fields 330, Reading documents with AI 350, Filing suggestions 400, Import from Gmail 420, On this device 500, App lock 550, Install 600, Browser extension 650, Account 700, About 800, Delete household 900, Leave household 950 (everybody but the owner). The screen draws the card and heading of each section. Page sections: the offer to lock fields 30, Details 100, Letter 150, Connections 200, Files 300, Suggested documents 350, Notes 400, Reminders 500, Recent activity 600, Accounts 250. Navigation: Home 100, Search 200, Ask 300, Files 500, Reminders 600, Readiness score 700, Family summary 800, People 900, Share links 920, Legacy access 990. The categories stand there as `category-<id>`, from 1000 on in the order of the registry, with Settings after them at 9000. Account actions: Switch household 100, Lock 700, Install 800. Ways to add files (`add.source`): Scan with the camera 100, Import from Google Drive 300, Import contacts 900. Banners: Offline and Household gone 100, Calendar left 200, Access requests 300, Changed access 400, Suggested new key for locked fields 450, Files from another app 500, Uploads 900. Page actions: Rename 100, Change type 200, History 300, Archive or Restore 800, Delete 900. File actions: Share link 250, between Print 200 and Rename 300.

The record screen puts each `page.section` panel into a card with its `title()`, so the panel renders only what goes below that heading. A panel whose card would be empty says so with `when`.

An `activity` describer says what was done without naming who did it, for example `connected “House policy” to “Sam”`, because the screen that lists events adds the person and the time. It is read on from the name, so it starts in lower case.

A `banner` panel whose elements float over the screen marks each of them with `data-floating`, so that the banners leave no gap for it. Banner panels also show to somebody who is signed in without an open household, where `vault` is null.

### Routes

| Path | Feature | Path | Feature |
|---|---|---|---|
| `/` | `home` | `/ask`, `/ask/:chatId` | `ask` |
| `/c/:category` | `records` | `/readiness` | `readiness` |
| `/p/:pageId` | `records` | `/summary` | `summary` |
| `/f/:fileId` | `files` | `/letters/:pageId` | `letters` |
| `/files` | `files` | `/people` | `members` |
| `/add` | `files` | `/links` | `links` |
| `/inbox`, `/inbox/:fileId` | `inbox` | `/join/:manifestId` | `join` |
| `/reminders` | `reminders` | `/legacy` | `legacy` |
| `/activity` | `activity` | `/scan` | `scan` |
| `/settings` | `settings` | `/inbox/shared/:shareId` | `intake` |
| `/checks` | `checks` | `/extension` | `extension-intake` |
| `/search` | `search` | `/contacts/import` | `people` |
| `/open` | `grants` | | |

`/inbox`, `/readiness`, `/summary`, `/people` and `/links` use `needs: 'full'`, and their nav entries, cards and commands are absent for a partial member. Ask and Search work on what the model holds. A `needs: 'full'` route opened by a partial member shows "Not shared with you".

Query contracts, used in place of importing another feature:

- `/c/:category?new=`: a record type of that category. The dialog for a new record opens and asks for its name.
- `/add?page=&folder=&slot=&docType=`: no `page` means the Inbox.
- `/scan?page=&folder=&slot=&docType=&replace=`: like `/add`. `replace` is the file ID a new scan takes the place of, and then the others do not count.
- `/f/:fileId?page=`: the page of a PDF to open at, from 1.
- `/search?q=`: the words to search for.
- `/activity?page=&by=&kind=`: a page ID, a member ID and a kind of `features/activity/list.ts`, or `opened` for the private view history. The Home tab reads the same.
- `/people?invite=`: opens the dialog for an invitation.

`uploads/dest.ts` reads and writes the part that says where files go (`destOf`, `queryOf`) and tells who may add there (`mayAdd`).

`/extension` talks to the extension through `chrome.runtime.sendMessage(VITE_EXTENSION_ID, message)`. `extension/protocol.ts` has the types and is used by both sides:

| Message | Answer |
|---|---|
| `{ t: 'list' }` | `{ items: { id, name, type, size }[] }`, oldest first |
| `{ t: 'chunk', id, from }` | `{ data }`, base64 of up to 8 MiB from that byte, or `{ gone: true }` |
| `{ t: 'ack', id, fileId }` | `{ ok: true }`, also when it is repeated. Only this deletes the item. |

Anything else, and anything from another origin, is answered with `null`. A page that was closed starts over with `list`; `findDuplicate` recognises a file that had arrived without its `ack`.

The router matches literal segments before parameters. `navigate(path, { replace })`, `route` (signal) and `<Link href>` come from `shell/router.ts`.

### Messages

```ts
// features/files/messages.en.ts
export default { title: 'Files', count: { one: '{n} file', other: '{n} files' } } as const satisfies Messages;
// use
import en from './messages.en.ts';
const t = messages('files', en);
t('count', { n: 3 });
```

`messages(ns, en)` returns a typed `t`. The namespace is the name of the folder that holds the message file, which is how a translation finds its place; two files with one namespace throw. Other locales load through `import.meta.glob`, which matches every `messages.*.ts` but the English ones and the tests, when chosen; missing keys fall back to English. No user-visible string may be hard-coded in a component. The pseudo-locale `en-XA`, compiled in by `VITE_PSEUDO=on`, brackets and accents every message, formatted value and registry label. `foundation/strings.spec.ts` walks every registered route in it, over a seed whose own text is bracketed, and fails on unbracketed letters. `i18n/format.ts`: `formatDate`, `formatInstant`, `formatMoney`, `formatNumber`, `formatBytes`, `formatRelative`.

## 5. Core services

```ts
// app/src/app.ts
export interface App {
  config: Config; auth: Auth; http: Http; drive: Drive; upload: UploadDeps; picker: Picker;
  cache: Cache; private: PrivateStore;
  vault: Signal<OpenVault | null>; jobs: ReadonlySignal<Jobs | null>;
  clock: Clock; locks: Locks;                   // locks.run(name, fn, { ifAvailable? })
}
export interface Clock { now(): number; sleep(ms: number, signal?: AbortSignal): Promise<void>; random(): number }
export function createApp(deps: AppDeps): App;  // tests pass fakes; boot.ts passes the browser
export const AppContext: Context<App | null>;   // the shell provides it
export function useApp(): App;
export interface AppDeps {
  config: Config; clock: Clock; locks: Locks; cache: Cache; fetch: Fetch; put: Put; gis: Gis;
  picker: (d: PickerDeps) => Picker;
  account: Account | null;                      // from the cached session; auth starts as 'expired' for this person
  jobs: JobDef[];
}
```

`createApp` starts the jobs when `app.vault` is set and stops them when it changes. `boot.ts` opens the cache first, because the cached session decides how auth starts.

### Configuration

| Variable | Default | Meaning |
|---|---|---|
| `VITE_GOOGLE_CLIENT_ID` | placeholder | OAuth web client. `deploy.yml` refuses to start without it, the key and the app ID. |
| `VITE_GOOGLE_API_KEY` | placeholder | Picker key. Its allowed sites must include the origin and `https://docs.google.com/*`. |
| `VITE_GOOGLE_APP_ID` | placeholder | Cloud project number |
| `VITE_DRIVE_SCOPE` | `drive.file` | or `drive` for a self-hosted copy |
| `VITE_CALENDAR` | `on` | Offers Calendar reminders, and includes the site pages and privacy text about them. `deploy.yml` refuses to start unless it is set to `on` or `off` explicitly. |
| `VITE_GMAIL_IMPORT` | `off` | Compiles the feature in |
| `VITE_EXTENSION_ID` | ID from `extension/key.pub` | Extension the app pulls from. The extension answers only `APP_ORIGIN` of `extension/origins.ts`, so a copy at another address needs a build of both. |
| `VITE_AI_ENDPOINT` | empty | One extra OpenAI-compatible base URL, added to the CSP |
| `VITE_PLAY_FINGERPRINT` | empty | Emits `/.well-known/assetlinks.json` for the package `dev.dortort.deedbox` |
| `VITE_VERSION` | `git describe` | Shown in Settings |
| `VITE_PSEUDO` | `off` | Offers the pseudo-locale; `build:full` sets it |

`config` is a frozen, typed object. A flag used to drop code must be compared inline (`if (import.meta.env.VITE_GMAIL_IMPORT === 'on')`) so the bundler removes the branch. `scripts/env.ts` writes the defaults of the switches into the environment before a build, because an unset one cannot be compared. `config.has('drive')` is the one branch on scope: it hides the grant prompt.

### Auth

```ts
export type AuthState =
  | { status: 'signed-out' }
  | { status: 'expired'; account: Account }
  | { status: 'active'; account: Account; expiresAt: number };
export interface Account { memberId: string; email: string; name: string; photoUrl: string | null }
export interface Auth {
  state: ReadonlySignal<AuthState>;
  signIn(hint?: string): Promise<Account>;      // the four click-only methods call GIS before any await
  renew(): Promise<void>;
  requestScope(scope: 'calendar'): Promise<boolean>;
  hasScope(scope: 'calendar'): boolean;
  token(signal?: AbortSignal): Promise<string>; // waits while expired
  invalidate(token: string): void;
  session(): AbortSignal;                       // aborted, with the reason of `signedOut()`, when this person signs out
  signOut(): Promise<void>;                     // forgets the token, wipes this device's cache
  disconnect(): Promise<'revoked' | 'unconfirmed'>; // deletes app-data files, revokes, checks, wipes
}
```

`gis.ts` loads `https://accounts.google.com/gsi/client` once with `loadGis()` and exposes `requestToken({ scope, prompt, hint, only }): Promise<TokenResult>` and `revokeToken(token)`. `TokenResult` is `{ token, expiresIn, scopes }`. A sign-in that fails rejects with `SignInError`, whose `kind` is `popup-blocked`, `cancelled`, `scope-missing` or `failed`. Gmail accounts use it directly with their own client and `only: true`, which sends `include_granted_scopes: false`. `gmailSessions.ts` keeps their tokens by address, in the memory of the tab, and forgets them on a sign-out. Nothing renews them by itself. A renewal that returns another account is rejected with `AccountMismatch`. The library reports a successful revoke even when the request was blocked, so `disconnect` then calls `about.get` with the old token, at most three times over ten seconds. Only a 401 counts as revoked; otherwise, or when the app-data files could not be deleted, the screen says it could not confirm and links to `myaccount.google.com/permissions`.

`drive.install` may be refused; the other two scopes may not. A sign-out holds for every tab of the browser, and `disconnect` and a sign-in with another account begin with one. Three things make sure that nothing of the person remains, whatever is under way:

1. The state becomes `signed-out` in this tab, and through `BroadcastChannel(cache.name)`, message `{ type: 'signed-out' }`, in the others. The shell closes the open vault in answer to the state.
2. Waiting requests are rejected, and those on their way are aborted through `session()`. `http.ts` and `upload.ts` take that signal when they are called, so a repeat after a 401 never goes out with the token of the next person. A request with a `token` of its own is not affected.
3. The cache key goes with the wipe, and the cache refuses every write that began under it (section 6).

### HTTP

```ts
export interface GoogleRequest {
  method?: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE'; url: string;
  query?: Record<string, string | number | boolean | undefined>;
  headers?: Record<string, string>; json?: unknown; body?: BodyInit;
  signal?: AbortSignal; timeoutMs?: number;     // default 30000
  deadline?: number;                            // by the clock; covers every wait, and a write is then sent once
  token?: string;                               // Gmail; default auth.token()
}
export interface Http { json<T>(r: GoogleRequest): Promise<T>; blob(r: GoogleRequest): Promise<Blob>; send(r: GoogleRequest): Promise<Response>;
  serverOffset(): number }                      // Google's clock minus this device's, in ms
export type GoogleErrorKind = 'unauthorized' | 'scope' | 'no-access' | 'rate' | 'quota' | 'policy' | 'conflict' | 'invalid' | 'offline' | 'server';
export class GoogleError extends Error { kind: GoogleErrorKind; status: number; reason: string }
export function signedOut(): GoogleError;      // kind 'unauthorized', reason 'signed-out'
```

- 401: invalidate, wait for a token, replay once. A request that brought its own `token` is not replayed.
- 429, 5xx, 403 `rateLimitExceeded` or `userRateLimitExceeded`: full jitter, base 1 s, cap 32 s, 6 tries. `sharingRateLimitExceeded` is not retried.
- 404, 403 `appNotAuthorizedToFile` and 403 `insufficientFilePermissions` map to `no-access`.
- `deadline` ends the wait for a sign-in, for a free place, between tries and for the answer, as `offline`. A write with a deadline is never replayed, neither after a 401 nor after a 5xx, because its content may be out of date by then. It is not sent at all when a device wakes up after the deadline.
- No answer, or none within `timeoutMs`, is `offline` and is not retried. `timeoutMs` ends when the response starts, except for `json()`, so a large download is not cut off.
- At most six requests at once; uploads have their own pool of two.
- `Date` response headers feed `serverOffset()`, used for stamps. They have whole seconds, so they only bound the offset, and it stays 0 while both clocks agree to the second. It belongs to the client, not the module, so that tests can hold several people with different clocks.

### Drive

```ts
export interface Drive {
  about(): Promise<About>;                                   // user, storageQuota, canCreateDrives
  setResourceKeys(keys: ReadonlyMap<string, string>): void;   // sent as X-Goog-Drive-Resource-Keys for these file IDs
  get(id: string, o?: { deadline?: number }): Promise<DriveItem>;
  list(q: string, opts?: { driveId?: string; space?: 'drive' | 'appDataFolder'; orderBy?: string; trashed?: true }): AsyncIterable<DriveItem>;
  ids(count: number, space?: 'drive' | 'appDataFolder'): Promise<string[]>;
  createFolder(m: NewItem): Promise<DriveItem>;
  createText(m: NewItem, text: string, o?: { deadline?: number }): Promise<DriveItem>;
  replaceText(id: string, text: string, mimeType: string, o?: { deadline?: number }): Promise<DriveItem>;
  update(id: string, m: ItemUpdate): Promise<DriveItem>;     // name, appProperties, trashed, addParents, removeParents
  copy(id: string, m: NewItem): Promise<DriveItem>;
  createShortcut(m: NewItem, targetId: string): Promise<DriveItem>;
  delete(id: string): Promise<void>;
  content(id: string, opts?: { revisionId?: string; signal?: AbortSignal; deadline?: number }): Promise<Blob>;
  read(id: string, opts?: { from?: number; signal?: AbortSignal }): Promise<Response>;   // as it arrives; 206 from a later byte
  startPageToken(driveId?: string): Promise<string>;
  changes(token: string, driveId?: string): Promise<{ changes: Change[]; next?: string; newStart?: string }>;
  revisions(id: string): Promise<Revision[]>;
  keepRevision(id: string, revisionId: string, keep: boolean): Promise<void>;
  deleteRevision(id: string, revisionId: string): Promise<void>;
  permissions: { list(id: string): Promise<Permission[]>; create(id: string, p: NewPermission): Promise<Permission>;
                 update(id: string, permissionId: string, p: PermissionUpdate): Promise<Permission>; delete(id: string, permissionId: string): Promise<void> };
}
```

Every call that knows the parameter sends `supportsAllDrives=true` (`about`, `generateIds` and `revisions.*` do not); lists add `includeItemsFromAllDrives=true`. Permission writes on one item run in sequence. `create*` treats 409 on a pre-generated ID as success after `get`. `createText` and `replaceText` send one multipart request, or an upload session for more than the 5 MB that Google takes in one. In `PermissionUpdate`, `expirationTime: null` is sent as the query parameter `removeExpiration=true`. Every list query adds `trashed=false`, or `trashed=true` when asked for the trash, which is how a trashed page is found again.

`DriveItem` holds the fields in one constant, `ITEM_FIELDS`: `id name originalFilename mimeType parents appProperties size md5Checksum sha256Checksum headRevisionId createdTime modifiedTime trashed ownedByMe owners lastModifyingUser driveId webViewLink thumbnailLink shortcutDetails capabilities(canEdit,canTrash,canDelete,canShare,canAddChildren) permissionIds hasAugmentedPermissions inheritedPermissionsDisabled`.

```ts
// upload.ts
export function uploadFile(d: UploadDeps, m: NewItem, file: File, o: { onProgress?(sent: number): void; signal?: AbortSignal }): Promise<DriveItem>;
export function replaceFile(d: UploadDeps, id: string, file: File, o: { onProgress?(sent: number): void; signal?: AbortSignal }): Promise<DriveItem>; // new content, same ID
export interface UploadDeps { http: Http; auth: Pick<Auth, 'token' | 'invalidate' | 'session'>; clock: Clock; put: Put }
export const xhrPut: Put;                       // the browser
export function fetchPut(send: Fetch): Put;     // Vitest
```

### Picker

```ts
export type PickRequest =
  | { kind: 'grant'; fileIds: string[] }                     // batches of 100, folders selectable
  | { kind: 'browse'; parent?: string; mimeTypes?: string[] }
  | { kind: 'folder'; sharedDrives: boolean };
export interface Picker { pick(r: PickRequest): Promise<string[]> }   // [] when cancelled
```

Picker must not open while a modal `dialog` is open. Its layout rules are in `ui/picker.css`.

### Calendar

```ts
export interface Calendar {
  calendars: { insert(c): Promise<CalendarInfo>; get(id): Promise<CalendarInfo>; patch(id, change): Promise<CalendarInfo>; delete(id): Promise<void> };
  events: {
    list(calendarId, window?): AsyncIterable<CalendarEvent>;  instances(calendarId, id, window?): AsyncIterable<CalendarEvent>;
    insert(calendarId, event): Promise<CalendarEvent>;  patch(calendarId, id, event): Promise<CalendarEvent>;  delete(calendarId, id): Promise<void>;
  };
}
export function createCalendar(app: Pick<App, 'http' | 'clock'>): Calendar;
```

Writes run one at a time. Creating a calendar is sent once and never retried, because nobody could find the calendar of a try whose answer was lost.

## 6. Data formats

All types are in `app/src/vault/formats.ts`. `schema` is 1 everywhere.

### Registers and merge

```ts
export interface Register<T = Json> { v: T | null; t: string; by: string; del?: true; src?: string; sensitive?: true; e?: Sealed }
export interface Sealed { k: string; n: string; c: string }  // key ID, IV, ciphertext; base64url. Replaces v (v is null)
```

`merge(a, b)` walks two documents. Each node has a rank: register (an object with string `t` and `by`), then plain object, then array or scalar, then missing.

- Different ranks: the higher rank wins whole.
- Two registers: the later `t`, then the greater `by`, then the greater canonical JSON of the whole register.
- Two plain objects: the union of keys, merged key by key.
- Two arrays or scalars: the greater canonical JSON. `schema` at the document root is the exception and takes the maximum.

Canonical JSON is RFC 8785 style: keys sorted by UTF-16 code unit, primitives as `JSON.stringify` writes them, `undefined` dropped. Unknown keys survive. Values inside `v` are never walked. String values under the keys `t` and `by` must occur only in registers. The function must be commutative, associative and idempotent; the property test includes mixed ranks and registers that differ only in `src` or `sensitive`.

`del: true` removes an entry from view; entries older than 90 days by Google's clock are purged on write, except those that the write itself brings. `live(map)` returns entries without tombstones.

### Drive layout

```
<Household name>/                    root; vault ID = this folder's ID
  vault.json
  Family summary.pdf                 written by the summary feature
  Inbox/
  Family/ Finance/ Insurance/ Property/ Legal/ Taxes/ Employment/ Business/ Passwords/ Contacts/ Family Resources/
    <Page title>/
      page.json
      <slot or user folder>/
      <originals>
  _system/
    access.json
    access/<memberId>.json
    inbox/<fileId>.json
    links.json
    links/<linkId>/
    activity/<memberId>.jsonl        archives: <yyyy-mm>.<memberId>.jsonl
    score.json
```

### Tags (`appProperties`)

| Tag | On | Value |
|---|---|---|
| `vf.kind` | everything | `vault` `vaultdoc` `inbox` `category` `page` `record` `folder` `file` `system` `access` `manifest` `extraction` `links` `linkcopy` `score` `activity` `shortcut` |
| `vf.vault` | everything | root folder ID |
| `vf.id` | page, record, folder, file, shortcut, linkcopy | page UUID (for a shortcut, the page that holds it); link ID on `linkcopy` |
| `vf.cat` | category, page, record, folder, file | category ID |
| `vf.type` | record: page type; file: document type | registry ID |
| `vf.status` | file, extraction | `inbox`, `filed`, or `removed` for an Inbox file or an extraction that its owner should trash |
| `vf.src` | file | `upload` `scan` `share` `drive` `gmail` `extension` `letter` `summary` |
| `vf.msg` | file from Gmail | `<messageId>:<partId>` |
| `vf.from` | file copied from the person's own Drive | ID of the original |
| `vf.slot` | folder | slot ID |
| `vf.doc` | vault | file ID of `vault.json`, chosen before the file is made |
| `vf.hash` | the saved Family summary | SHA-256 of what it was made from; it says nothing about the content |

Tags hold no names or values from records. Key plus value must be at most 124 UTF-8 bytes; `tags.ts` checks it. If tags are missing on an accessible `page.json`, they are rebuilt from its content. Shortcuts never enter `model.files`; they are used only through `FileEntry.shortcutId`.

### `vault.json` (`application/json`)

```ts
export interface VaultDoc {
  schema: 1; kind: 'vault'; id: string; createdAt: string; mode: 'my-drive' | 'shared-drive';
  documents?: { access?: string; links?: string; score?: string; activity?: string }; // file IDs, never changed; activity is the founder's
  name: Register<string>;
  folders: Record<string, Register<string>>;      // 'inbox', 'system', 'system.inbox', 'system.access', 'system.links', 'system.activity', and category IDs
  order: Record<string, Register<number>>;        // page UUID -> position within its category
  onboarding: Record<string, Register<string>>;   // readiness question -> answer
  dismissed: Record<string, Register<true>>;      // suggestion IDs
  locks?: Register<LocksConfig>;                  // section 11
  sealing?: Record<string, Register<string>>;     // file ID -> since when its older revisions have to go
  unlocked?: Record<string, Register<string>>;    // member ID -> key ID they last unlocked with
}
```

### `page.json` (`application/vnd.deedbox.page+json`)

```ts
export interface PageDoc {
  schema: 1; kind: 'page'; id: string; createdAt: string;
  type: Register<string>; title: Register<string>; archived: Register<boolean>; notes: Register<string>;
  fields: Record<string, Register<FieldValue>>;
  connections: Record<string, Register<{ auto: boolean; label?: string }>>;   // key: page UUID
  reminders: Record<string, Register<Reminder>>;
  reminderState: Record<string, Register<ReminderState>>;                     // same keys as reminders
  files: Record<string, Register<FileEntry>>;                                 // key: Drive file ID
  removed: Record<string, Register<true>>;                                    // files, folders or the page folder itself that their owner should trash
  folders: Record<string, Register<{ slot?: string; accountId?: string }>>;   // key: Drive folder ID
  order: Record<string, Register<number>>;                                    // file or folder ID -> position
  accounts: Record<string, Register<ServiceAccount>>;
  accountNumbers: Record<string, Register<string>>;                           // key: account ID; always sensitive
}
// FieldValue, Money, Address, Share and Repeat are defined in registry/fields.ts and re-exported here
export type Repeat = 'NONE' | 'DAILY' | 'WEEKLY' | 'MONTHLY' | 'YEARLY';
export type FieldValue = string | number | boolean | string[] | Money | Address | Share[];
export interface Money { amount: string; currency: string }                   // decimal string, ISO 4217
export interface Address { lines: string[]; city: string; region: string; postcode: string; country: string }
export interface Share { name: string; pageId?: string; percent: number | null }
export interface Reminder {
  title: string; due: string; notify: ('P0D' | 'P7D')[]; repeat: Repeat;
  notes: string; auto: string | null;                                          // rule ID when automatic
}                                                                              // key: UUID, or `auto:<ruleId>` for automatic ones, so two devices agree
export interface ReminderState { doneThrough: string | null; muted: boolean }  // last occurrence marked done
export interface FileEntry {
  docType: string | null; summary: string | null; keywords: string[];
  extracted: Record<string, FieldValue>;                                       // with the service of a bill, and never sensitive fields
  addedBy: string; addedAt: string; source: string;
  linkedFrom?: string;                                                         // page UUID that holds the file itself
  shortcutId?: string;
}
export interface ServiceAccount {
  name: string; serviceType: string; folderId: string | null; notes: string;
  from?: string;                                                               // the bill it was made from, until somebody edits it
  isApart?: true;                                                              // wanted beside one that would fit, so never joined
}
```

- Drive is the truth for a file's existence, name and folder; `files` adds what Drive cannot hold. A file tagged with the page ID but missing from `files` is shown and gets an entry on the next write. That entry only fills a gap: it bears the time of the file, so one that somebody has really written wins.
- A connection is written on both pages. If the sides differ, the newer register wins and the other side is repaired when editable. The repair copies the register with its time, so a later removal from a device that was offline still wins. An ID that does not resolve shows as "Hidden item".
- A field the type does not declare appears under Other details.
- `src` on a field is the file it came from.
- `due` is the first occurrence and never moves when a reminder is done. The next one is the first occurrence after `doneThrough`, counted from the day of `due`, so month ends do not drift. A `due` moved past `doneThrough` is open again. Marking as done covers every occurrence that has passed.
- An automatic reminder has `auto` set to the ID of its rule and stands under `auto:<ruleId>`. Its `due` always follows the field, so nobody edits it by hand; title, notes, `notify` and `repeat` belong to people once they change them. While its field has a date it can be muted but not removed, because the tombstone goes after 90 days and the job would add it again. Clearing the field removes the reminder and keeps its `reminderState`. A reminder whose rule the type does not declare is left alone and is edited like any other.
- A reminder always belongs to a record. Those for the whole household go into one of type `resources.instructions` with a derived ID, so that two devices do not make two.
- Values that change for different reasons are separate registers (`order`, `removed`, `reminderState`, `accountNumbers`), so unrelated edits never overwrite each other.

### Field values

Types and `normaliseField(def, raw): FieldValue | null` are in `registry/fields.ts`. Every writer (forms, validators, extraction, import) must pass values through it. `null` means empty, and clearing a field writes `del: true`; empty strings and lists are never stored.

| Kind | Type | Stored form | Example |
|---|---|---|---|
| `text` | string | trimmed; the validator's normal form if it has one | `GB29NWBK60161331926819` |
| `multiline` | string | `\n` line ends, outer blank lines removed | `Gate code\nthen left` |
| `date` | string | `YYYY-MM-DD` | `2027-03-31` |
| `money` | `Money` | plain decimal with a point, no grouping; ISO 4217 code | `{ "amount": "1250.50", "currency": "EUR" }` |
| `number` | number | finite | `3` |
| `percent` | number | 0 to 100 | `12.5` |
| `boolean` | boolean | | `true` |
| `select` | string | the option's `value`, never its label | `single` |
| `list` | string[] | trimmed, no empties, order kept | `["Bob", "Rob"]` |
| `country` | string | ISO 3166-1 alpha-2, upper case | `DE` |
| `address` | `Address` | trimmed parts; country as above or empty | |
| `phone` | string | as typed, trimmed | `+44 20 7946 0000` |
| `email` | string | trimmed, domain in lower case | `ann@example.com` |
| `url` | string | absolute; `https://` added when no scheme was typed | `https://example.com/` |
| `shares` | `Share[]` | percent as above | |

### Other JSON documents

```ts
export interface AccessDoc { schema: 1; kind: 'access'; members: Record<string, Register<Member>> }
export interface Member {
  email: string; name: string; pageId: string | null; role: 'owner' | 'full' | 'partial' | 'legacy';
  scope: ScopeItem[];                                                          // empty unless partial
  grants: { itemId: string; permissionId: string }[];
  manifestId: string | null; invitedAt: string; expiresAt: string | null; enforcedBy: 'drive' | 'app' | null;
  legacy?: { waitMonths: number | null; confirmedAt: string | null; kitPrintedAt: string | null };
}
export type ScopeItem = { kind: 'category' | 'page' | 'file'; id: string; access: 'view' | 'edit' }; // category ID, page UUID or file ID
export interface ManifestDoc {
  schema: 1; kind: 'manifest'; vaultId: string; vaultName: Register<string>; memberId: string; role: Register<Member['role']>;
  locked: Register<boolean>;                                                   // locked fields are on; partial members cannot read vault.json
  items: Record<string, Register<{ kind: string; pageId: string | null }>>;     // key: Drive item ID
}
export interface LinksDoc { schema: 1; kind: 'links'; links: Record<string, Register<ShareLink>> }
export interface ShareLink {
  sourceFileId: string; name: string; copyFileId: string; permissionId: string; url: string;
  recipient: string | null;                                                    // null: anyone with the link
  passphrase: boolean; createdAt: string; createdBy: string; expiresAt: string;
  enforcedBy: 'drive' | 'app'; status: 'active' | 'pendingDelete' | 'ended';
}
export interface ScoreDoc { schema: 1; kind: 'score'; snapshots: Record<string, Register<{ score: number; areas: Record<string, number> }>> } // key: date
export interface ExtractionDoc {
  schema: 1; kind: 'extraction'; fileId: string;
  status: Register<'reading' | 'ready' | 'failed'>; error?: Register<string>;
  suggestion: Register<Suggestion>;                                             // section 9
  accepted?: Register<AcceptPlan>;                                              // written before the first side effect of an accept
}
export interface AcceptPlan {
  page: { id: string; create: { type: string; title: string; itemIds: PageItemIds } | null };
  dest: FileDest; name: string; docType: string | null; summary: string | null; keywords: string[];
  fields: Suggestion['fields']; reminders: Suggestion['reminders']; connections: string[];
  account?: { id: string; create: { name: string; folderId: string; isApart?: true } | null; serviceType: string }; // its number is one of `fields`, and so is the service
  company?: { id: string; name: string; itemIds: PageItemIds };                // a contact to make and connect
  leave?: string;                                                              // the record that loses what this file had filled in
}
export interface PageItemIds { folder: string; record: string }                // pre-generated Drive IDs
```

An extraction document waits in `_system/inbox` until its file is filed:

- One without a `status` value is still to be read. That is how a person asks for another reading, also of a filed file, and it works while suggestions are off.
- A `reading` status holds for ten minutes. After that any device takes over. A device keeps its own claims in the cache partition `reading/<vaultId>`, with how often it has begun, so it takes them over at once after a restart.
- When two devices have each made one for the same file, the oldest counts.
- Who reads a file claims it with the status `reading`, which others respect for ten minutes. The result is written only while that very claim stands, nobody has accepted, and the content is still the one that was read. Otherwise the file is read again, or nothing is written. A result never makes an extraction document anew.
- `error` is `password`, `broken` or `unavailable` from `DocumentError`, `refused` when Drive keeps the file back, `interrupted` when the browser ended three times while it read it, or `ai:` and the kind of an `AiError`. All but the last fail the file until somebody has it read again. After the last the local suggestion stays.
- A new record without a name from the document is called after its type. Such a document is never clear enough to be filed as suggested, and never matched to a record by title.
- `replacedBy` in `inbox/plan.ts` says which files of a slot a new one takes the place of: those of its own type, and the policy when it is a renewal.
- A member who cannot trash one marks it with `vf.status` `removed`. `inbox-accept` trashes those on a device that may, and those that nobody has needed for a day.

The ID of a record that an accept makes is derived from the ID of the extraction document, so two people who accept the same item make one record. The first `accepted` stays. A register that somebody has written after it is left alone, also when it is a removal.

A member key is the `permissionId`. A legacy designee without a permission has the key `legacy:<uuid>`. When that person is later invited, the old key gets a tombstone and the same `Member`, with its `legacy` block, is written under the new one.

Whoever has a `legacy` block is the designee, with or without access of their own. Only the owner names one, and there is one at a time; of two that were named at once, the longest known counts. Somebody who is in the roster already gets the block under their own key. Whoever changes a `Member` must keep the block, and somebody who is removed stays the designee under a new `legacy:` key.

An overdue link (`status: 'active'`, `expiresAt` past) is shown in red.

### Activity (`application/x-ndjson`)

One JSON object per line, sorted by `(t, id)`:

```ts
export interface ActivityEvent {
  id: string; t: string; by: string; type: string;
  page?: string; file?: string; title?: string;                                // title at the time; omitted for Passwords
  created?: string[];                                                          // Drive item IDs this event created
  data?: Record<string, Json>;                                                 // field keys, never sensitive values
}
```

Types: `page.create` `page.update` `page.type` `page.move` `page.archive` `page.restore` `page.trash` `connection.add` `connection.remove` `folder.create` `file.upload` `file.file` `file.move` `file.rename` `file.trash` `inbox.accept` `reminder.create` `reminder.done` `reminder.remove` `letter.save` `member.invite` `member.change` `member.remove` `member.legacy` `link.create` `link.end` `summary.save` `vault.export` `vault.settings` `vault.lock` (`data.step`: `on`, `off`, `passphrase` or `key`). Private log only: `view`. Not shown: `record.save`, when an edit was uploaded more than a minute after it was made, or when a device has derived a reminder, so that the history does not take the upload for a change made in Drive. Never stored, but derived for the screens: `outside.add` `outside.change` (not `drive.`, which `check-dist` takes for a scope). `inbox.accept` is written last and on top of the events of its steps: it names the file, the record, the items `created` for the record and the company, and in `data` the keys of the fields, the reminders, the connections and the `tier` of the suggestion. `OpenVault.log` stamps each event at least 1 ms after the one before it and stores them one at a time, so the events of one tab keep the order in which they happened. An event that several devices may finish and report gets a derived `id`, and readers count it once. So does one about a reminder that comes from a date, with whoever has set the date as `by`. `member.legacy` has a `step` in `data`: `name`, `confirm`, `kit` or `remove`. The feature that owns an operation supplies its describer.

`activity/merge.ts` derives a `outside.add` or `outside.change` from `createdTime`, `modifiedTime` and `lastModifyingUser` of a record or file when no event of the same person about it lies within two minutes. For a person with a log it waits five minutes, because their event may still be on its way. A partial member has no log, so all their changes show up like this. Google keeps only the last change of an item, so there is at most one for each.

### Private store (`appDataFolder`)

`PrefsDoc` in `formats.ts` is the type of `prefs.json`. Each of its maps is missing until something is written to it.

| File | Shape |
|---|---|
| `prefs.json` | `{ schema, kind:'prefs', vaults: { [vaultId]: Register<{ name, role, lastOpenedAt }> }, recents: { [id]: Register<{ vaultId, kind:'page'\|'file' }> }, ui: { [key]: Register<Json> }, calendars: { [vaultId]: Register<string> }, gmail: { [vaultId/email]: Register<GmailSettings> }, gmailRuns: { [vaultId/email]: Register<GmailRun> } }` |
| `views.jsonl` | Activity format, type `view`, with the ID of the page or file but no title, and the household in `data.vault` |
| `chat-<id>.json` | `{ schema, kind:'chat', vaultId: Register<string>, title: Register<string>, turns: { [key]: Register<{ role, text, citations: { kind:'page'\|'file', id, page }[], files: string[], checklist: { title, items, pageId? }\|null }> } }` |
| `ai.json` | `{ schema, kind:'ai', provider: Register<string>, model: Register<string>, key: Register<string> }` |

`ui` keys: `theme`, `locale`, `files.view`, `category.view`, `checks`, `inbox.suggestions` (on unless `false`), and `home.start.` followed by `twoStep`, `install` or `hidden`, and `calendar.` followed by a vault ID (`gone` when the calendar was deleted in Google Calendar, `hidden` when the person declined). The order of `recents` is the time of its registers. `PrivateStore` exposes `doc<T>(name)` with the same API as vault documents, `docs<T>(prefix)` for all documents of one kind, and `log(name)`. A key of `turns` is the time in milliseconds with 13 digits, `-`, eight random characters, and `.0` for a question or `.1` for its answer, so two devices can ask in one chat at once and the order of the keys is the order of the turns. The AI key must never be written to IndexedDB, logs or exports, so `ai.json` is read with `{ cache: false }`.

### Local storage and IndexedDB

`localStorage` holds two values: `deedbox.ai` (active provider name, for CSP narrowing) and `deedbox.theme`.

IndexedDB `deedbox`, one per origin, is wiped when a different account signs in:

| Store | Key | Value |
|---|---|---|
| `session` | `last`, `key`, `lock` | sealed last account and last vault ID, cache-key record, app-lock record |
| `items` | `[vaultId, itemId]` | sealed `{ item: DriveItem, doc?: Json }` |
| `blobs` | `fileId` | sealed bytes, plus plain `vaultId, md5, size, usedAt, critical` |
| `drafts` | `id` | sealed scan pages and shared files not yet uploaded; never evicted |
| `outbox` | auto | sealed `{ fileId, patch, create?, uploadedAt?, createdAt }`, plus plain `vaultId` |
| `events` | auto | sealed activity events not yet confirmed, plus plain `vaultId` |
| `cursors` | `vaultId` | `{ token, rebuiltAt }` |

Sealed means `{ iv, c }`, AES-256-GCM under the cache key.

Cache Storage holds `deedbox-files` (the app itself) and, once somebody has downloaded the WebGPU model, `webllm/model`, `webllm/config` and `webllm/wasm`. The model holds nothing personal, so only its `remove()` deletes it.

The key record is `{ id, key, copy }`, or `{ id, locked }` while App lock encrypts (section 11). Only `session.start` makes one, at a sign-in on a clean device, and only `wipe()` removes it. Every write checks the `id` in its own transaction and is rejected with `signedOut()` when the sign-in it belongs to is over; reads are then empty. A cache handle follows the present sign-in. `pin()` gives one that never follows into the next: an open vault (`v.app.cache`) and the private documents of a person use such a handle.

The service worker has no key, so it writes shared files as plain blobs to a second database, `deedbox-incoming`. That one has a fixed version, 1, and a single store, `files`, with key path `id` and a `Draft` of kind `shared` as its value (`openIncoming` in `store/db.ts`). So an old worker can never block an upgrade of the main database. Boot calls `adoptIncoming()` as soon as somebody is signed in and the cache key is available; until then the files stay where they are. The app-lock screen says how many files are waiting, and `boot.ts` goes on only when it is unlocked. `wipe()` without a vault clears both databases.

```ts
// store/cache.ts
export interface Cache {
  name: string;                                                       // of the database, and of the BroadcastChannel between its tabs
  session: { get(): Promise<Session | null>; set(s: Session): Promise<void>; start(s: Session): Promise<void> };
  lock: CacheLock;                                                    // App lock, section 11
  pin(): Cache;                                                       // the same cache, for the present sign-in only
  loadVault(vaultId: string): Promise<CachedItem[]>;                  // decrypted
  cursor(vaultId: string): Promise<{ token: string; rebuiltAt: string } | null>;
  apply(vaultId: string, c: { put: CachedItem[]; remove: string[]; cursor?: string; rebuiltAt?: string; outbox?: OutboxEntry & { key?: number }; events?: ActivityEvent[] }): Promise<void>; // one transaction; a cursor without rebuiltAt keeps the old time; an outbox key replaces that entry
  outbox(vaultId: string): Promise<(OutboxEntry & { key: number })[]>; dropOutbox(key: number): Promise<void>;
  unsent(vaultId?: string): Promise<number>;                          // changes that wait to be saved, of one partition or of all
  events(vaultId: string): Promise<(ActivityEvent & { key: number })[]>; dropEvents(keys: number[]): Promise<void>;
  withEvents(): Promise<string[]>;                                    // partitions that hold any
  blob(fileId: string): Promise<Blob | null>; sealBlob(fileId: string, b: Blob, m: BlobMeta): Promise<void>;
  blobs(): Promise<(BlobMeta & { fileId: string })[]>; dropBlob(fileId: string): Promise<void>;
  putDraft(d: Draft): Promise<void>; drafts(kind: Draft['kind']): Promise<Draft[]>; dropDraft(id: string): Promise<void>;
  incomingCount(): Promise<number>; adoptIncoming(): Promise<void>;   // moves held files into drafts of kind 'shared'
  wipe(vaultId?: string): Promise<void>;
}
export interface Draft { id: string; kind: 'scan' | 'shared'; vaultId?: string; createdAt: string; meta: Json; parts: Blob[] }
export interface CachedItem { item: DriveItem; doc?: Json }
export interface Session { account: Account; vaultId: string | null } // the key and lock records stay inside store/
export function openCache(name?: string): Promise<Cache>;             // default 'deedbox'; shared files are in `<name>-incoming`
// vault/privateStore.ts
export interface PrivateStore {
  doc<T>(name: string, o?: { cache?: false }): { value: ReadonlySignal<T | undefined>; load(): Promise<T | undefined>; edit(change: (e: Editor, current: T | undefined) => void): Promise<void> };
  docs<T>(prefix: string): { value: ReadonlySignal<ReadonlyMap<string, T>>; load(): Promise<void> };   // by name; one listing, and only what is new is read
  log(name: string): Log;
  names(prefix: string): Promise<string[]>; remove(name: string): Promise<void>; removeAll(): Promise<void>;
}
```

## 7. Documents and sync

```ts
// sync/docs.ts
export interface DocRef {
  fileId: string;
  create?: NewItem;                                           // made on first flush if absent
  base?: { [key: string]: Json };                             // members of a new document that are not registers: kind, id, createdAt
  also?: Json;                                                // what other copies of the document hold; the edit replaces it and it joins this one
}
export interface Docs {
  get<T>(fileId: string): T | undefined;                      // cached, upcast
  edit<T>(ref: DocRef, change: (e: Editor, current: T | undefined) => void): Promise<void>;
  flush(): Promise<void>;
  state(fileId: string): ReadonlySignal<'saved' | 'saving' | 'waiting'>;
  settled(fileId: string): Promise<void>;                     // resolves when step 5 below has confirmed every pending edit
  overruled: ReadonlySignal<Overruled[]>;                     // local values that lost a merge
}
export interface Editor {
  set(path: string[], v: Json, extra?: { src?: string; by?: string; sensitive?: true; e?: Sealed }): void; // with e, v is not stored
  del(path: string[]): void;
  adopt(path: string[], register: Register<unknown>): void;   // as it is, with its own time and person, so what is newer still wins
}
export type Items = Signal<ReadonlyMap<string, CachedItem>>;  // by Drive ID
export type SyncDeps = Pick<App, 'auth' | 'cache' | 'clock' | 'drive' | 'http' | 'locks'>;
export function createDocs(d: SyncDeps, vaultId: string, items: Items, onLate?: (fileId: string) => void): Docs;
```

`openVault` makes one `Items` signal per vault and gives it to the documents, the feed and the model. The feed and the documents write it, and the model is computed from it. `vaultId` is the cache partition; the private store uses `private`.

`edit` stamps registers (`t = max(now + serverOffset, replaced.t + 1 ms)`), updates the cache and the outbox in one transaction, and resolves then. The save starts by itself, and so do the later check and every retry, so nobody has to call `flush` after an edit; `openVault` calls it once for what an earlier tab left, and the private store does the same after each sign-in, for its activity files too. An edit that sets a register to the value it has writes nothing, whoever wrote that value. `Editor` must be used for every change; nothing writes a register by hand.

Flush, per file, under Web Lock `doc:<fileId>`:

0. Every round has 30 seconds from here to the end of its upload, whatever it has to wait for. Then it is given up.
1. Read `headRevisionId` (or `md5Checksum` if absent), then the content.
2. `next = merge(upcast(remote), patch)`. If nothing changes, go to 5.
3. Upload once and keep the returned head. After a 429 or a 5xx, wait and go to 1, at most six times. After a 401, give up the lock, wait for the sign-in and start again.
4. Read the head. If it moved and the patch is not covered, repeat from 1, at most 5 times, then report `waiting`.
5. At least 60 s later, in this tab or the next one, read the content again. Drop the outbox entry only if the patch is covered; otherwise go to 2. An uploaded entry expires 30 days after its upload. One that was never uploaded stays until it is.

`state` is `saved` from step 4 on, `waiting` while the network, the sign-in or a newer schema holds up a save. A tab waits for its token before it takes a lock, so that it never holds up a tab that can save. A passing error is retried after 30 s. Content that was merged before a wait is never uploaded after it, because it would erase what others have saved and confirmed meanwhile. `flush` does not wait for a sign-in.

Autosave: text inputs call `edit` after 2 s idle and on blur.

`sync/feed.ts`: `createFeed(deps, vaultRef, items)` with `rebuild()`, `poll()`, `ingest(items: (string | DriveItem)[])`, `status`. Order of a rebuild: start token, tag listing, replay. The tab that rebuilds or polls holds Web Lock `feed:<vaultId>` for that run, a second poll meanwhile does nothing, and the other tabs receive the result through `BroadcastChannel(cache.name)`, which is `deedbox` in the app. Every module that talks between tabs must use `cache.name`, so that tests can hold several browsers in one process.

In a shared drive whose change log is refused, the stored cursor is `listed:<time>`. Each poll then lists what was modified since five minutes before that time, ordered by `modifiedTime`. This shows neither moves nor deletions, so everything is listed again after ten minutes.

The feed has no timer and no DOM access: the shell polls when a household opens, on focus, when the connection returns and every 30 s while the page is visible. It never calls `rebuild()`. `ingest` fetches single items at once, after an operation or a grant, or takes them as Drive has just returned them: what is gone or trashed leaves the cache, and an editable `page.json` without tags gets them back. `poll` rebuilds by itself when there is no cursor, when Drive refuses it and after 7 days. It resolves when the network or the sign-in is missing, and `status` says so; after a new sign-in it catches up by itself. `rebuild` rejects. Create the feed before the cache is read. `showCached` in `sync/items.ts` is the only way from the cache into `items`: it keeps what the feed has put there meanwhile, reads and shows in one turn so that no removal by another tab is lost, upcasts, and adds the unsent edits of all tabs.

`sync/log.ts`: `createLog(deps, { fileId, create?, vaultId, space })` with `append(event)`, `read(): Promise<ActivityEvent[]>`, `flush()`. It flushes after 10 idle seconds and at 20 events; the caller flushes when the tab hides. `read` gives the live file and what is unsent. Archives lie beside the live file with its tags, named `<yyyy-mm>.` and its name, and can repeat events, so readers join by ID, with `union`, `readEvents` and `archiveMonth` of the same file. `clear` deletes the events, the archives and what is unsent; only the private log uses it. When the tab hides, `flushWhenHidden` of `activity/household.ts` sends the own log and the views.

`sync/migrate.ts`: `CURRENT_SCHEMA`, `migrations`, `upcast(doc)`, `fence: ReadonlySignal<boolean>`. When a document's schema is higher than `CURRENT_SCHEMA`, `edit` rejects with `NewerSchema` and the shell shows "Reload to update".

## 8. Vault

```ts
// vault/open.ts
export interface OpenVault {
  app: App; id: string; driveId: string | null; me: string; role: 'owner' | 'full' | 'partial';
  model: Model; docs: Docs; feed: Feed;
  log(e: { id?: string; type: string; page?: string; file?: string; created?: string[]; data?: Record<string, Json> }): void; // no-op for partial
  editable: ReadonlySignal<boolean>;            // false offline, or behind the schema fence
}
export function findVaults(app: App): Promise<VaultRef[]>;    // tag query merged with prefs.json; `left` marks what this person has left
export function markLeft(app: App, vaultId: string): Promise<void>;
export function markReturned(app: App, vaultId: string): Promise<void>;
export function leftVaults(prefs: PrefsDoc | undefined): string[];
export function createVault(app: App, o: { name: string; parentId?: string; members?: Record<string, Member> }): Promise<VaultRef>; // members: people already in a shared drive
export function openVault(app: App, ref: VaultRef): Promise<OpenVault>;

// vault/model.ts
export interface Model {
  vault: ReadonlySignal<VaultDoc | null>;       // null for partial
  pages: ReadonlySignal<ReadonlyMap<string, Page>>;
  recordIds: ReadonlySignal<ReadonlyMap<string, string>>;     // the document that counts for each record, also in the owner's trash
  files: ReadonlySignal<ReadonlyMap<string, VaultFile>>;     // includes Inbox files
  folders: ReadonlySignal<ReadonlyMap<string, VaultFolder>>;
  unreadable: ReadonlySignal<readonly UnreadableRecord[]>;   // records whose page.json is damaged
  item(id: string): DriveItem | undefined;
  items(kind: TagKind): readonly DriveItem[];   // everything of one kind that is where it belongs
  system<T>(kind: 'access' | 'links' | 'score' | 'manifest'): ReadonlySignal<T | null>; // 'manifest' is this person's own
  locked: ReadonlySignal<boolean>;              // vault.json has locks that are not off, the own manifest says so, or neither can be read
}
export interface Page { id: string; doc: PageDoc; type: PageType | null; category: string; title: string; recordId: string; folderId: string | null; can: Capabilities; modifiedAt: string }
export interface VaultFile { id: string; item: DriveItem; pageId: string | null; folderId: string | null; entry: FileEntry | null; status: 'inbox' | 'filed'; can: Capabilities }
```

`role`: `owner` if the root is `ownedByMe` or this person is `owner` in `access.json`; `full` if `vault.json` is editable; else `partial`. In partial mode the model is built from tags alone. In a shared drive nobody owns the root, so until `access.json` exists the owner is whoever wrote the first line of `vault.json`.

A tag counts only where the household puts such an item, because whoever may edit one item can change its tags, content and age. The root names `vault.json` (`vf.doc`), and `vault.json` names the folders that everything else has to be in. Of several folders or documents of one record, and of several manifests of one person, the one that the fewest people can open counts (`permissionIds`), and then the oldest. A partial member cannot see the folders around and goes by their own manifest.

`system(kind)` reads the first document of that kind, which is the oldest except for manifests, and `items(kind)[0].id` is the ID to write it with. Maps nobody has written to are empty in the model, never missing.

`createVault` generates the IDs of the root and of `vault.json` together and tags the root with the second (`vf.doc`). It then writes `vault.json` with the IDs of all folders and household documents, and creates each of them under its ID. `vault.json`, `access.json`, `links.json`, `score.json` and the owner's activity file are created whole with `createText` and not through `docs.edit`: when several devices finish a creation at once, the first file under an ID counts and the others adopt it, where a merge would mix their IDs. `members` is kept in the cache partition `creating/<vaultId>` until the roster is saved, so an interrupted run that goes on in the same browser completes the roster, also when another device has made it meanwhile. Opening a vault as owner or full member recreates missing folders from the same IDs, so an interrupted creation completes itself. It also creates `access.json` with the owner, the owner's activity file, `links.json` and `score.json`. The activity files of `members` are made with the roster, that of anybody else with their invitation; until it exists, their events are not logged. A folder that the owner deleted for good gets a new ID. So does `vault.json`: the root then names the new one, which takes over the folders that are there. Another member never replaces one they cannot see, because it may only be missing a grant.

A category in the registry but not in `vault.json.folders` (added by a later release) is handled at open by an owner or full member:

1. Read `vault.json` again. If a category folder with that `vf.cat` exists, write its ID and stop.
2. Otherwise generate an ID, write the register, and wait for `docs.settled`.
3. Create the folder with the ID that won. 409 counts as success.

If the winning ID has no folder but another folder carries the tag, the register is rewritten to the existing one. Partial members see the category only if it is added to their scope.

Operations are functions on `OpenVault`, all built in M0; features add screens and describers. Each one updates tags in the same `files.update` that moves an item, writes both sides of a link, and logs its event.

```ts
// vault/ops/pages.ts
createPage(v, i: { type: string; title: string; fields?: Record<string, FieldValue>; id?: string; itemIds?: PageItemIds }): Promise<string>; // page UUID
editPage(v, pageId, change: (e: PageEditor) => void): Promise<void>;
changeType(v, pageId, type): Promise<void>;                                // moves the folder if the category changes
archivePage(v, pageId, archived: boolean): Promise<void>;
trashPage(v, pageId): Promise<void>;  restorePage(v, pageId): Promise<void>;
reorderPages(v, category, pageIds: string[]): Promise<void>;
// vault/ops/files.ts
export type FileDest = { to: 'inbox' } | { to: 'page'; pageId: string; folderId?: string; slot?: string };
uploadTo(v, dest: FileDest, file: File, o: { source: string; docType?: string; msg?: string; id?: string; name?: string; onProgress?; signal? }): Promise<string>;
copyTo(v, dest: FileDest, original: { id; name }, o: { source: string; id?: string }): Promise<string>; // files.copy; the original stays
moveFile(v, fileId, dest: FileDest): Promise<void>;                        // the entry moves with it
linkFile(v, fileId, pageId): Promise<void>;                                // second location, with a Drive shortcut
unlinkFile(v, fileId, pageId): Promise<void>;                              // takes it off that page again
renameFile(v, fileId, name): Promise<void>;
setFileType(v, fileId, docType: string | null): Promise<void>;
trashFile(v, fileId): Promise<void>;                                       // or marks it removed
createFolder(v, pageId, name, o?: { slot?: string; accountId?: string; id?: string }): Promise<string>;
renameFolder(v, folderId, name): Promise<void>;  trashFolder(v, folderId): Promise<void>;
reorderFiles(v, pageId, ids: string[]): Promise<void>;                     // file and folder IDs
findDuplicate(v, file: File): Promise<VaultFile | null>;                   // before upload, SHA-256, up to 50 MB
findDuplicateOf(v, fileId): VaultFile | null;                              // in Drive: cached sha256Checksum, then md5Checksum
// vault/ops/accounts.ts
accountsOf(page): Account[];  billsFolderOf(v, pageId, account): VaultFolder | null;
saveAccount(v, pageId, accountId, { name, serviceType, notes, number? }): Promise<void>;  removeAccount(v, pageId, accountId): Promise<void>;
ensureBillsFolder(v, pageId, accountId): Promise<string>;                  // made again when it is gone or cannot be seen, so only when a person asks for it
reachBillsFolder(v, pageId, accountId): Promise<string | null>;            // null when there may be one that this person has not picked
seesBillsOf(v, page, account): boolean;                                    // false while a document that somebody else has added is out of reach
moveBills(v, pageId, accountId, fileIds: string[]): Promise<void>;
// vault/ops/connections.ts
connect(v, a, b, o?: { auto?: boolean; label?: string }): Promise<void>;  disconnect(v, a, b): Promise<void>;
connectionsOf(pages, pageId): Map<string, Connection | null>;             // what both sides add up to; null when removed
// vault/ops/connectionsMatch.ts
nameKeysOf(page): Set<string>;  proposeConnections(pages, pageId): ConnectionProposal[];  likelyLabel(a, b): string | undefined;
// vault/ops/dismiss.ts
canDismiss(v): boolean;  isDismissed(v, suggestionId): boolean;  dismiss(v, suggestionId): Promise<void>;  bringBack(v, suggestionId): Promise<void>;
// vault/content.ts
openContent(v, fileId, signal?): Promise<Blob>;                            // cache, then Drive, then cache
keepContent(v, fileId, signal?): Promise<boolean>;                         // for the offline job; false when there is no room
isCritical(v, fileId): boolean;                                            // its document type is flagged `offline`
```

`createPage` and `createFolder` with an ID that already exists create only what is missing and return it, so an interrupted run can be repeated. The other operations can be repeated too; `trashPage`, `trashFile` and `trashFolder` succeed when the item is gone already. `uploadTo` and `copyTo` with an `id` from `drive.ids` can be repeated without leaving a second file, and `name` is shown instead of the file's own, which stays its original name. A file that is uploaded or moved into the folder of a slot takes the first type in that slot's `accepts`, unless it has a type already. If the folder goes into the trash during an upload, `uploadTo` moves the file to the slot's present folder or rejects. A second location is logged as `file.file`, one that is taken away as `page.update` with the key `files`, and a renamed or trashed folder as `page.update` with the key `folders`.

```ts
// vault/ops/pages.ts; null deletes
export interface PageEditor {
  title(v: string): void; notes(v: string): void; type(v: string): void; archived(v: boolean): void;
  field(key: string, v: FieldValue | null, o?: { src?: string; by?: 'pipeline'; restore?: Register }): void; // restore: an earlier value, kept as it was
  connection(pageId: string, v: { auto: boolean; label?: string } | null): void;
  reminder(id: string, v: Reminder | null, o?: { from?: Register<unknown> }): void; // from: the date it was derived from, whose time it bears
  reminderState(id: string, patch: Partial<ReminderState>): void;
  file(fileId: string, patch: Partial<FileEntry> | null): void; removed(fileId: string): void;
  folder(folderId: string, v: { slot?: string; accountId?: string } | null): void;
  order(id: string, position: number): void;
  account(id: string, v: ServiceAccount | null): void; accountNumber(id: string, v: string | null): void;
}
```

`editPage` collects the calls, normalises field values, marks sensitive ones from the registry and seals them when locked fields are on, then writes one patch. A value that does not fit its field rejects with `RangeError` instead of clearing it. Sensitive values never enter `extracted`. It then renames or moves the folder of the page and updates its tags, and logs what changed: `page.update` once with the changed keys, and the types for reminders, connections, archive and type. Features must never call `docs.edit` on a page document.

A reminder written with `from` takes the time and author of that register, unless the reminder that is there is newer: then it is written with the time of now, like any other. Two devices that derive a reminder from the same date therefore write the same register, and an edit that somebody made offline after the date changed still wins.

`vault/fieldLock.ts` exports `fieldLock: Signal<FieldLock | null>`, `readField(page, key): { state: 'value'; v } | { state: 'locked' } | { state: 'empty' }` and `readAccountNumber(page, accountId)` with the same result. `FieldLock` is `{ kid, seal(scopeId, key, value: Json): Promise<Sealed>, open(scopeId, key, sealed): Promise<Json> }`, and `open` also accepts keys listed in `previous`; opened values are kept in memory so `readField` is synchronous. All readers must use these two. Account numbers are sealed with the key `account/<accountId>/number`. `requestUnlock: Signal<(() => Promise<boolean>) | null>` is set by the locked-fields feature while a household with keys is open and the person is a full member; screens that need a sealed value call it, and calls at the same time share one dialog. It gives the focus back to the place of the control that called it. The key is dropped after 10 minutes without use, when the household is closed, and when another device has made a new key. If `model.locked` is true and `fieldLock` is null, writing a sensitive value rejects with `LockedFields`. `openSealed(page): Promise<boolean>` waits until every sealed value of a record is open, and is false when one stays locked; whoever looks for copies of the values in a text must call it first. Partial members never have the key, so their sensitive fields are read-only while locked fields are on.

`vault/history.ts` reads earlier versions of a page record (decision 0017):

```ts
listVersions(v, pageId): Promise<Version[]>;                               // newest first, without the present one
openVersion(v, pageId, versionId): Promise<PageDoc>;
compareVersion(page, past): Difference[];                                  // title, type, fields and notes
restoreValues(v, pageId, values: PastValue[]): Promise<void>;              // also for a value in docs.overruled
```

`forms/` has the controls for registry fields. `<FieldInput def value onChange>` calls `onChange` only with values that fit, and `onProblem` when what is typed does not. `<FieldValueView def value>` shows a value, masked when it is sensitive, and `<FieldReadView def read>` takes what `readField` gives and offers to unlock. `valueText(def, value)` in `forms/values.ts` is the same as plain text.

### Jobs

```ts
// jobs/runner.ts
export type JobState = { status: 'idle' | 'running' | 'failed'; lastRun: string | null; error?: string };
export interface Jobs {
  request(id: string): Promise<void>;           // run now, from any tab; settles with that run
  state: ReadonlySignal<Record<string, JobState>>;
  stop(): void;
}
export function createJobs(v: OpenVault, defs: JobDef[]): Jobs;
```

- Jobs run in the tab that holds Web Lock `jobs:<vaultId>`. `request` and `state` cross tabs over `BroadcastChannel(cache.name + ':jobs:<vaultId>')`.
- Jobs run concurrently. Only `after` orders them. A failed predecessor does not block its successors.
- Each job has at most one run and one queued rerun.
- A job must write nothing when nothing changed, because its own writes trigger `change` again.
- Failures surface in a banner whose Retry calls `request`.

| Job | On | After | Milestone |
|---|---|---|---|
| `owner-cleanup` (`needs: 'any'`; trash own items that others marked removed) | open | | M5 |
| `grants` (manifests) | open, change | | M5 |
| `links-expiry` | open | | M5 |
| `access-expiry` | open, change | | M5 |
| `drift` | open, change | `grants`, `access-expiry` | M5 |
| `gmail` | open | | M6 |
| `inbox-accept` (finish an interrupted accept, trash extractions nobody needs) | open | | M3 |
| `inbox-accounts` (join the service accounts that two devices made from bills for one account) | open, change | `inbox-accept` | M3 |
| `inbox-read` | open, change | `gmail` | M3 |
| `auto-reminders` (`needs: 'any'`, so that a member who sees only some records keeps those in step; passes over what this person cannot edit) | open, change | | M4 |
| `calendar` | open, change | `auto-reminders` | M4 |
| `score` | open, change | | M4 |
| `offline` | open, change | | M2 |
| `connections-repair` (also merges folders that two devices made for one slot; the emptied one goes when it is 8 days old, because an upload into it can last that long) | open | | M2 |
| `seal` (seals what is stored in plain text or under an older key, puts it back after turning off, and deletes the older revisions; without the key only the last) | open, change | `grants` | M6 |

### Search

```ts
// search/index.ts
export type SearchResult = { kind: 'page'; page: Page } | { kind: 'file'; file: VaultFile };
export function searchIndex(v: Pick<OpenVault, 'model'>): { search(query: string): SearchResult[]; toJSON(): unknown }; // one per household
export const findRelated: Signal<((query: string, documents: Iterable<SearchDocument>) => string[]) | null>;            // set by suggest/semantic.ts
// search/inside.ts
export function searchInside(v: OpenVault, query: string, signal: AbortSignal): Promise<VaultFile[]>;                    // Drive's fullText
```

`search` returns the best first and archived records last. It brings the index up to date before it answers and reads the model as signals, so a component that calls it while rendering follows every change. `search/documents.ts` decides what is indexed, and nothing sensitive, sealed or undeclared may get in there. Records that are about the same as the query in other words come below those that have its words. `suggest/semantic.ts` finds them once the model for filing suggestions is loaded. Searching loads it from this device and never downloads it.

## 9. Registry, reading and suggestions

### Registry

```ts
// registry/index.ts
export interface Category { id: string; label: string; folder: string; icon: string; order: number; intro: string; types: PageType[]; documents: DocType[] }
export interface PageType {
  id: string; label: string; group?: string; hints: string[];         // hints: phrases for classification
  fields: FieldDef[]; expects: string[];                              // document type IDs shown as suggested documents
  account?: FieldDef[];                                               // what a bill says about its service account; only on types that hold accounts
  folders?: string[]; slots?: { id: string; folder: string; accepts: string[] }[];
  reminders: { id: string; field: string; title: string; notify: ('P0D' | 'P7D')[]; repeat: Repeat }[];
  connects: { type: string; label: string; byField?: string }[];      // byField: match a field to that page's title or alias
  identifiers: string[];                                              // field keys that identify the page exactly
}
export interface FieldDef {
  key: string; label: string; kind: FieldKind; sensitive?: true; primary?: true;
  options?: { value: string; label: string }[]; validator?: 'iban' | 'vin' | 'swift' | 'sortcode' | 'mrz'; help?: string;
}
export type FieldKind = 'text' | 'multiline' | 'date' | 'money' | 'number' | 'percent' | 'boolean' | 'select' | 'list' | 'country' | 'address' | 'phone' | 'email' | 'url' | 'shares';
export interface DocType { id: string; label: string; pageTypes: string[]; hints: string[]; anchors?: string[]; offline?: true }
export const registry: { version: number; categories: Category[] };
export function pageType(id: string): PageType | undefined;
export function docType(id: string): DocType | undefined;
export function categoryOf(typeId: string): Category | undefined;
// registry/fields.ts: FieldValue types and normaliseField (section 6)
// registry/countries.ts: COUNTRIES, ISO 3166-1 alpha-2 codes
// registry/validators.ts: M0 has the signatures, ACCEPTED_TYPES, MAX_FILE_BYTES and shape checks; M2 completes it
export function findAll(text: string): Found[];                       // dates, IBANs, VINs, passport lines with offsets
export function validate(kind: NonNullable<FieldDef['validator']>, v: string): { ok: boolean; warning?: string; normal?: string };
export const ACCEPTED_TYPES: { mime: string; ext: string[] }[]; export const MAX_FILE_BYTES: number;
```

Category IDs: `family` `finance` `insurance` `property` `legal` `taxes` `employment` `business` `passwords` `contacts` `resources`. Type IDs are `<category>.<name>`. `anchors` are regular-expression strings that settle the type alone. A contact and a family person use the same field keys, so conversion only changes type.

### Contracts for the document pipeline

```ts
// app/src/pipeline/types.ts
export interface DocText { pages: { n: number; text: string; from: 'text' | 'ocr' }[]; truncated: boolean }
export type ReadDocument = (file: Blob, mime: string, o: { signal: AbortSignal; onProgress?(done: number, total: number): void }) => Promise<DocText>;
export interface Candidate<T> { id: T; score: number }
export interface Suggestion {
  tier: 'local' | 'model'; docType: string | null; pageType: string | null;
  types: Candidate<string>[];                                          // best first; three shown when the margin is under 0.10
  pageId: string | null; pages: Candidate<string>[];                   // existing pages
  title: string | null; summary: string | null; keywords: string[];
  fields: { key: string; value: FieldValue | null; e?: Sealed; sensitive?: true; from: 'validator' | 'model'; page: number | null; quote: string | null; warning?: string }[]; // e seals { value, quote }; both are then null
  reminders: { ruleId: string | null; title: string; due: string }[]; connections: string[]; institution: string | null;
}
export type SuggestLocal = (v: OpenVault, text: DocText, fileName: string) => Promise<Suggestion>;
export type SuggestWithModel = (ai: AiProvider, v: OpenVault, text: DocText, local: Suggestion, signal: AbortSignal) => Promise<Suggestion>;
```

Implementations: `pipeline/read.ts` (`readDocument`), `suggest/local.ts` (`suggestLocal`), `ai/extract.ts` (`suggestWithModel`). Sensitive values and their quotes get the same protection as in `page.json`: the two suggest functions flag them, and the Inbox job, which knows the file ID, seals them before it writes, with `sealValue(scopeId, key, value)` from `vault/fieldLock.ts` when locked fields are on, with the file ID as scope. If locked fields are on and not unlocked, they are left out: the field stays with a null value and the `warning` `locked`, and the item says so. Accepting reseals them under the page ID. The same holds for `AcceptPlan`. The Inbox job composes the three. `isNeverSent(v, file)` in `suggest/secrets.ts` keeps the files of the category Passwords, and Family summaries, from `suggestWithModel`. Reading caps: 50 MB, 200 pages of text, 20 pages of OCR. An office file may unpack to 50 MB in all and take a minute. The search for columns on a page of a PDF has a fixed budget; beyond it, lines are read across.

`suggestWithModel` takes page type or document type IDs in `types` and answers with the same sort. What the model chose is the only entry, unless the local suggestion was sure of another type: then both are there and a person decides. With another type than the local one it looks for the record again, with `findPlace` of `suggest/local.ts`. A quote or the title of a reminder that repeats a sensitive value is left out or replaced, unless the field is sensitive itself. It returns the reminders of the local suggestion while the type is the same, plus those a model proposed with `ruleId: null`. The Inbox job adds what `autoReminders` finds in the final fields. `warning` is `ambiguous-date` or `check-digit` from the validators, or `unverified` when the quote is on no page; `page` and `quote` are then null.

`readDocument`:

- Rejects with a `DocumentError` (`preview/problem.ts`) whose `problem` is `password`, `broken` or `unavailable`, or with the reason of `signal`. `unavailable` means that a file of the app could not be loaded, for example offline, so trying again may help. `<Preview>` uses the same three.
- `truncated` is true whenever there was more to read. A file over 50 MB gives no pages and `truncated`. A kind of file without words that Deedbox can read, such as a video or a photo in a format this browser cannot show, gives no pages and `truncated: false`.
- `n` counts from 1: pages of a PDF, slides, or sheets of a workbook. Everything else is one page. What has no pages of a fixed size stops at a million characters.
- Lines come in the order a person reads them, separated by `\n`: across a row that holds a label and its value, down a column of running text. A word cut by a hyphen at the end of a line is whole. Cells of a table in an office file are separated by a tab, and dates in a workbook read `YYYY-MM-DD`.
- `from` is `ocr` when the page had fewer than 32 characters of its own and its picture gave more.
- It may be called several times at once. Text recognition takes one page at a time. Cancelling stops it within the page.

`suggestLocal` works in this order: phrases that settle a type and numbers that identify a record, then names and addresses, then similarity plus 0.1 x normalised BM25. It answers without the model until that has loaded and starts loading it. `suggest/embed.ts` has `loadModel(): Promise<void>`, which a job awaits before its first suggestion when it wants the better answer, and `modelState` with the progress. The promise also resolves after a failure, and the next call tries again. `scripts/assets/potion.ts` writes the model in eight parts to `/app/vendor/potion/<hash>/`, with its licence beside it. A development server has no such files, so it compares words.

- `pageId` is set only when one record is clearly ahead. `types` and `pages` have one entry when the best is at least 0.10 ahead and up to three otherwise. A best type that the model scores below 0.45 is never alone, so nobody files a leaflet by accident.
- Sensitive values are only marked. `suggestLocal` does not know the file ID, so the Inbox job seals them.
- `slotFor(pageType, docType)` in `suggest/records.ts` says which slot of the record a document goes to.
- `institution` is a name from `registry/institutions.json`, and only while no company record has it. `newCompany(name)` in `suggest/institutions.ts` gives the record to propose.

`suggest/accounts.ts` reads and matches the service account of a bill:

- `isBill(docType)` holds for `contacts.bill` and `property.utility-bill`. For these, `serviceType` and `accountNumber` are among the `fields` of a suggestion, also when the record is a home, because a person can still choose the company. The number is sensitive, so it is sealed, covered and kept from quotes like any other. A bill that names no known record and a known institution starts a company.
- `matchAccount(accounts, { number, service })` goes by the number first, whatever its spelling, then by the service among accounts without a number. It answers `unsure` when several fit, when a number is locked, and when a number was read without a service while some account has none.
- `proposeAccount` in `inbox/plan.ts` is null when nothing was read. `File as suggested` makes an account only when a number was read, and leaves what is unsure to a person.
- `billsFolderFor` in `inbox/account.ts` carries it out. It reads the record from Drive first, fills only what the account lacks, and gives the folder for the bill, or null when that is out of reach. It runs again after the move, in case another device has joined the account with its own meanwhile.
- `joinAccounts` keeps the account with the lower ID. It touches only accounts with `from`, so none that somebody made or edited by hand, and none with `isApart`. It leaves them alone while `seesBillsOf` is false. The folder of the other one stays, empty, because a bill may still be on its way there.

`reminders/auto.ts` holds the one rule function, `autoReminders(type: PageType, fields): { ruleId; title; due; notify; repeat }[]`, built in M3 for suggestions and used by the `auto-reminders` job in M4. Accepting writes a reminder with a `ruleId` under `auto:<ruleId>` with `auto` set, so the job finds it and adds no second one. A reminder that somebody unticked while its date was filed is muted under that key, so the job does not bring it up. Only a reminder a model proposed gets a UUID.

### Uploads, preview and PDF

```ts
// app/src/uploads/queue.ts (M2)
export function enqueue(v: OpenVault, dest: FileDest, files: File[], o: { source: string; docType?: string; names?: ReadonlyMap<File, string> }): Promise<string[]>; // file IDs
export const queue: ReadonlySignal<UploadItem[]>;
export function retry(key: number): void;  export function cancel(key: number): void;

// app/src/preview/Preview.tsx (M2; highlight in M3)
export function Preview(p: { file?: VaultFile; blob?: Blob; page?: number; highlight?: { page: number; quote: string } }): VNode;

// app/src/markdown/ (M3)
export function Markdown(p: { text: string; links?: false }): VNode;  // Markdown.tsx; its first heading is an h2
export function markdownBlocks(markdown: string): PdfBlock[];         // blocks.ts: the same document for renderPdf

// app/src/pdf/render.ts (M3); nothing else imports pdfmake
export function renderPdf(doc: PdfDoc, signal?: AbortSignal, onProgress?: (fraction: number) => void): Promise<Blob>;
export interface PdfDoc { title: string; footer?: string; blocks: PdfBlock[] }
export interface PdfRun { text: string; bold?: true; italic?: true; link?: string }
export type PdfBlock =
  | { kind: 'heading'; level: 1 | 2 | 3; text: string }
  | { kind: 'contents' }                                                // lists the headings below it with page numbers
  | { kind: 'paragraph'; runs: PdfRun[] }
  | { kind: 'list'; ordered: boolean; start?: number; items: PdfRun[][] }
  | { kind: 'table'; header: string[]; rows: PdfRun[][][] }
  | { kind: 'qr'; value: string; caption: string }
  | { kind: 'image'; jpeg: Blob; width: number; height: number; fullPage: true } // its own page, in the proportions of the image and as large as fits on A4
  | { kind: 'pageBreak' };
```

The promise of `enqueue` resolves once every file is in Drive or was given up. A file that failed holds it up until somebody retries or cancels it, so a caller can keep its copy until then. While the session has ended, uploads show as `paused` and go on after the next sign-in.

`highlight` opens the PDF at that page, marks the quote in the pdf.js text layer and scrolls to it. Only letters and digits are compared, in the reading order of `readDocument`, so white space, hyphens and capitals do not matter. A page that is only a picture is shown without a mark. The page changes when the page number or the quote does.

A line feed in a `PdfRun` starts a new line. Each line with characters that the font lacks, such as Hebrew, Arabic or an emoji, becomes a picture, so its text cannot be selected. A test in Node has neither the address of the fonts nor a canvas, so it mocks `pdf/fonts.ts` and `pdf/draw.ts` with `app/test/pdf.ts`, whose `readPdf` tells what is on each page.

In a browser a worker lays the pages out, and stopping ends it. The first two thirds of that time pass before the first `onProgress`, so until then a screen shows progress without a value.

`markdown/` works on the tokens of `marked` and never makes HTML. Tags show as they were written, links lead only to `http`, `https`, `mailto` and `tel`, and of a picture only its words are shown.

### Family summary

```ts
// app/src/summary/ (M4)
export function buildSummary(v: OpenVault, o: { sensitive: boolean; keepLocked?: boolean; onProgress?: (fraction: number) => void }, signal: AbortSignal): Promise<Blob>; // build.ts
export function saveSummary(v: OpenVault, o: { sensitive: boolean; onProgress?: (fraction: number) => void }, signal?: AbortSignal): Promise<string>; // save.ts: the file ID
export function savedSummary(v: OpenVault): VaultFile | null;          // state.ts
```

`buildSummary` prints what this device can open. `saveSummary` always prints the sensitive values of a household with locked fields as "Locked", also while they are unlocked, because no plaintext of them may be in the vault. Without `sensitive`, copies in other texts go through the covers of `ask/cover.ts`.

There is one saved summary: the oldest file with `vf.src` `summary` directly in the vault root. Saving again replaces its content, then sets `vf.hash`, the digest of the household's name, order, members without their `legacy` block, record documents and file list. A summary is out of date when `hashOf(sourceOf(v))` differs from the tag. A test in Node stubs `document` with a `baseURI`, because the links lead back to the address of the app.

### Export

```ts
// app/src/export/ (M4)
export function exportHousehold(v: OpenVault, o: { name: string; sensitive: boolean; onProgress?: (p: ExportProgress) => void }, signal: AbortSignal): { zip: ReadableStream<Uint8Array>; missing: readonly Missing[] }; // export.ts
export function sizeOfExport(v: OpenVault, sensitive: boolean): { files: number; bytes: number }; // plan.ts
export function choosePlace(app: App, name: string, bytes: number): Promise<Place | null>; // place.ts, called while a click is handled
```

The ZIP is made while it is read. `Records.json` comes after the documents, because it names their paths and has `null` for those that are missing. A document that cannot be read goes to `missing` and the export continues. So does a record whose `page.json` is damaged: its documents are there, and the damaged file as it is when sensitive details are wanted; it fails as a whole only when Google cannot be reached or the sign-in has ended. The saved summary at the vault root is replaced by a new one, and partial members get none, as everywhere else.

Without `sensitive`, records and contacts go through the covers of `summary/document/texts.ts`, and files that `isNeverSent` names stay out. Like a download of the summary, an export shows locked values only while they are unlocked.

Where there is no save picker, the ZIP is first a file `export-<uuid>.zip` in the origin-private storage. It is plaintext, so a Web Lock of its name guards it for as long as its tab needs it, and `clearCopies` removes all others at start. `/settings?export=show` leads to the section.

### Letters

A letter is a file with `vf.src=letter` of the type `text/markdown` in the folder of a Family Resources record; the oldest is the letter, and any others are versions of it. `/letters/:pageId?file=<fileId>` opens a certain one. The file is made with the first words, after a search on Drive for one that another device has made.

`features/letters/letter.ts` saves 2 s after the last keystroke. Drive has no conditional write, so a save compares the head revision with the one it knows, and afterwards looks whether another revision slipped in just before its own. In the first case the text on this screen becomes a new file, and in the second the text of the other person does. Text is never merged. What could not be saved stays in memory when the screen is left, until the household is closed.

The PDF of a letter has `vf.src=letter` too, and saving it again replaces its content. The eulogy wizard takes facts from a fixed list of fields that leaves out everything sensitive, contact details and health, and shows them before anything is sent.

### Readiness score

`registry/readiness.json` holds eight areas, whose items are worth 100 points together, and the questions about the household. `registry/readiness.ts` has its types. A `record` condition with `written` counts only a record with notes, a field or a document in it, so the empty one that holds the reminders of the whole household is not taken for a letter. An item with `unless` is dropped when that question is answered with no.

```ts
// score/compute.ts, pure
compute(registry: Readiness, model: Pick<Model, 'pages' | 'files'>, answers: Answers): Score; // { score, areas, suggestions }
levelOf(score: number): Level; // start, progress from 40, good from 70, ready from 90
// score/household.ts
scoreOf(v: OpenVault): Score;  answersOf(v: OpenVault): Answers;
answer(v: OpenVault, questionId: string, value: 'yes' | 'no'): Promise<void>;
```

- The points of a dropped item go to the rest of its area, and those of a dropped area to the other areas, each in proportion. An unanswered question drops nothing.
- An item about several records counts by the share of them that have it. Archived records do not count. A locked field counts as filled, because the score never opens a value.
- The score is rounded down, so 100 means that nothing is missing. The gain of a suggestion is the difference of two rounded scores.
- A suggestion about a detail or a reminder waits until the record it belongs to exists, as long as that record is itself suggested.
- Hiding a suggestion is `dismiss(v, 'readiness:<itemId>')` and does not change the score.
- Job `score` keeps the first new score of a UTC day and does not replace it on the same day, so two devices that are briefly apart cannot take turns. The history shows the present score as today's.

### AI provider

```ts
// app/src/ai/types.ts
export interface AiProvider {
  id: 'anthropic' | 'openai' | 'openrouter' | 'custom' | 'chrome' | 'webgpu';
  maxInputChars: number;
  generateStructured(r: { system: string; messages: { role: 'user' | 'assistant'; content: string }[]; schema: JsonSchema; signal: AbortSignal }): Promise<unknown>;
}
export class AiError extends Error { kind: 'key' | 'browser-blocked' | 'refused' | 'too-long' | 'rate' | 'offline' | 'bad-output' }
export const activeProvider: Signal<AiProvider | null>;
export function checkShape(schema: JsonSchema, value: unknown): boolean;  // local check of every result

// app/src/ai/providers/<name>.ts default-exports ProviderDef[]; ai/active.ts collects them with import.meta.glob
export interface ProviderDef {
  id: AiProvider['id']; label: string; defaultModel: string; needsKey: boolean;
  state(): Promise<'ready' | 'downloadable' | 'downloading' | 'unavailable'>;
  create(o: { key: string; model: string; onProgress?(fraction: number): void }): Promise<AiProvider>;   // from a click when a download is needed
  remove?(): Promise<void>;                                                                             // deletes a downloaded model
}
```

The two models on the device, `chrome` and `webgpu`, need no key and ignore `model`, because each has one. If `state()` is `unavailable`, `create` rejects with an `AiError` of kind `browser-blocked`, and its message says why in the language of the person: no graphics processor, too little space and so on. Other kinds carry a technical message. `create` for a `webgpu` model that is here already loads nothing: the engine starts with the first question and ends after five minutes without one. It runs in a worker that `scripts/assets/webllm.ts` builds into `/app/vendor/webllm/`, so that it is not among the chunks kept for offline use. Files in `ai/providers/` itself are providers; what a provider needs lies in a folder of its name.

`ai/active.ts` is the one place that decides which provider is on:

```ts
export const providers: readonly ProviderDef[];
export function isOnDevice(p: { id }): boolean;  export function nameOf(p: { id }): string;      // what screens call it
export function choiceOf(app): { def: ProviderDef; model: string; key: string } | null;   // from ai.json; reads signals
export async function loadChoice(app): Promise<void>;                                     // call it before choiceOf on a screen
export const providerHere: ReadonlySignal<string | null>;                                 // on this device, with its hosts open
export function turnOnHere(id: string): void;                                             // reloads and tries it out in the settings
```

`ai/request.ts` has what all cloud adapters share: errors by kind without the words of the service, and one more try when an answer misses the schema. `ai/testing/fakeProvider.ts` answers from a script for the tests of every feature. Whatever a feature sends to a provider is listed in `site/privacy/ai.md` and in `disclosures` of `features/ai-settings/services.ts`; people read both before they turn one on. The word for a provider in the interface is "AI service". In end-to-end tests, `AiSettings` of `e2e/support/aiSettings.ts` turns one on.

Schemas use only `type`, `properties`, `required` (all), `additionalProperties: false`, `items`, `enum`, and `["string","null"]`. `ai/types.ts` is complete in M0, including `checkShape`.

`ai/hosts.ts` maps a provider ID to the hosts it calls. `scripts/csp.ts` and `main.ts` both read it. It is empty until M3, so earlier releases allow no AI host.

`ai.json` syncs between a person's devices and `localStorage['deedbox.ai']` does not. When they differ after sign-in, `activeProvider` stays null and Settings and Ask offer "Turn on <provider> on this device", which sets the local value and reloads. Signing out clears the local value, so the next person on a device starts without a provider. Deleting the key removes `ai.json` itself, because an earlier version of the file would still hold it.

### Ask

```ts
// app/src/ask/loop.ts
export async function ask(ai: AiProvider, v: OpenVault, turns: readonly Turn[], o: { signal: AbortSignal; onCall?(call: Call): void; read?: ReadDocument }): Promise<Turn>;
```

Each step of the model is one structured answer: calls of `search`, `get_page`, `read_file` or `list_gaps`, or the answer with its citations, a checklist and the Inbox files to file. The schema of the eighth step has no calls, and neither has the one after which there would be no room left. The loop checks every step itself with `checkShape`, so a step with any other tool fails as a whole and runs nothing. The tools read only the model of the open household and its files, which is why a partial member gets nothing more than they can see, and why a document that gives orders can at worst cause a wrong answer. The app does everything else after a click: it saves a checklist with `createPage`, and links files to `/inbox/:fileId`.

A citation stays only if a tool has returned its ID, and its page only if the model was given that page. Answers are shown with `<Markdown links={false}>`, because an address that a model writes could carry data out of the household.

`ask/hidden.ts` puts `(hidden)` in place of sensitive fields and account numbers, and of copies of them in texts, also where they are spelt with other spaces. IBANs and the coded lines of passports are covered everywhere. `ask/cover.ts` decides whose values count: for a record its own, for a file those of its record, of every record it is linked to and of its suggestion in the Inbox. Values that can be told from other words (`isDistinct`) count in every text of the household. It opens sealed values before each result. A value that stays locked cannot be found in a text, so the notes, summaries and files that may repeat it are then left out, and long numbers in names too. Notes and files of the category Passwords are never read, also when a file is only linked from there, and neither are Family summaries. Files that a person adds to a question follow it as a `<result>`, because a file can be called anything.

A result takes at most half of the room that is left in `maxInputChars`, and the earlier turns of a chat at most a quarter of it.

## 10. Sharing

```ts
// app/src/sharing/scope.ts
covers(m: Pick<Member, 'role' | 'scope'> & { manifestId?: string | null }, item: { kind: string; category?: string; pageId?: string; fileId?: string }): boolean;
// app/src/sharing/manifests.ts
createManifest(v, memberId, member): Promise<string>;      reconcileManifests(v): Promise<void>;
missingGrants(v): ReadonlySignal<string[]>;                requestGrants(v, ids): Promise<{ granted: string[]; missing: string[] }>;
endManifest(v, manifestId): Promise<void>;                 // trashed by its owner, else emptied
manifestsOf(v, memberId: string | null): DriveItem[];      // null: those that were ended but are still there; the roster says whose is whose
missingOf(v, memberId): string[];                          // what one member has added or shares by link, and is missing here
invitationPath(manifestId, email): string;                 // '/join/<id>?for=<email>', for appAddress
listed(doc): [string, Entry][];                            // the most needed items first
listedIn(v): [string, Entry][];                            // over every manifest this person can read
// app/src/sharing/places.ts
placesOf(entries, ids): Place[];                           // links to the items in Google Drive; also for GrantHelp.tsx
// app/src/sharing/permissions.ts
canExpire(p, o: { isFolder: boolean; expiresAt: string; now: number }): boolean;    explainRefusal(error): string | null;
grantWithExpiry(drive, itemId, p: NewPermission, expiresAt: string | null, now?: number): Promise<{ permission: Permission; enforcedBy: 'drive' | 'app' | null; emailFailed: boolean }>;
// app/src/sharing/roster.ts
putMember(v, memberId, patch: Partial<Member>): Promise<void>;  patchMember(v, memberId, patch): Promise<void>;  editRoster(v, change: (e: Editor, members) => void): Promise<void>;  rekeyMember(v, from: string, to: string): Promise<void>;  rosterOf(v): Record<string, Member>;  dropMember(v, memberId): Promise<void>;
// app/src/sharing/members.ts
invite(v, i: { email: string; role: 'full' | 'partial'; scope: ScopeItem[]; expiresAt: string | null; pageId: string | null }): Promise<{ joinUrl: string; emailFailed: boolean; manageUrl: string | null }>;
changeMember(v, memberId, to: Pick<Member, 'role' | 'scope' | 'expiresAt'>): Promise<void>;  removeMember(v, memberId): Promise<{ stillOwns: string[] }>;
provide(v, memberId): Promise<void>;                       // makes the manifest and activity file that a member lacks
// app/src/sharing/members/access.ts
isFromAround(error): boolean;                              // the access comes from a folder around the household
endAllOthers(v): Promise<void>;                            // whoever is not the owner, also those the roster does not know
// app/src/sharing/drift.ts, and drift/state.ts for feature.ts files
checkDrift(v): Promise<void>;  endExpired(v): Promise<void>;  driftOf(v): ReadonlySignal<Finding[]>;
accept(v, finding): Promise<void>;  endOutside(v, finding): Promise<void>;
// app/src/sharing/links.ts
createLink(v, { fileId, recipient: string | null, lasts, locked, message }, onStep?): Promise<{ id; link: ShareLink; passphrase: string | null; emailFailed: boolean }>;
endLink(v, linkId): Promise<void>;                         // safe to repeat
endLinksOf(v, memberId): Promise<void>;                    // those that somebody has made
linksOf(v): [string, ShareLink][];                         // the newest first, ended ones included
linkState(link, now): 'making' | 'unfinished' | 'active' | 'overdue' | 'leftover' | 'ended';
expireLinks(v, signal): Promise<void>;                     // the job `links-expiry`
// app/src/reminders/calendar.ts (M4)
householdsWithCalendar(app): Promise<string[]>;           // vault IDs; Disconnect removes each before the preferences go
removeCalendar(app, vaultId): Promise<boolean>;            // asks for no permission: false without it, or when the delete failed; drops the prefs entry only after 2xx, 404 or 410
// app/src/household/delete.ts
deleteHousehold(v, onStep): Promise<void>;                 // links, people, calendar, trash, forget; safe to repeat; rejects with CalendarStays before the trash
linksOutOfReach(v): ShareLink[];                           // links of others that it cannot end
ownedByOthers(v): { id, name, owner }[];
forgetHousehold(app, id, { keepUnsent }?): Promise<void>;  // closes it, wipes its cache, drops the prefs entry last
finishDeletions(app): Promise<void>;                       // forgets trashed households, except the one that is open
// app/src/household/access.ts
seemsLost(v): boolean;                                     // the cache no longer has what the role of this person shows them
accessNow(v): Promise<VaultRef | null>;                    // what Drive says
// app/src/household/rename.ts
renameHousehold(v, name): Promise<void>;
```

`reconcileManifests` also sets `locked` in every manifest from `vault.json.locks`, unless they are `off`. A device removes an entry only when it has seen the item itself and it is gone or no longer covered, because an item that a person has not picked looks the same to them as one that is gone. A partial member adds what they create to their own manifest, from which the owner's device learns of it.

`createLink` lists a link as `pendingDelete` without a `permissionId`, waits until that is saved, and only then shares the copy. So a copy that somebody outside can open is always on the list. An entry that is still like this after ten minutes was interrupted, and the job ends it. A copy that was never listed is not shared, and its creator's device deletes it after a day. `endLink` deletes the permission first. A copy that a member can neither delete nor put into the trash stays `pendingDelete` for the job of its owner. It deletes or unshares only an item that carries the tag of this link, whatever ID the list has. Only its creator may take a copy that is not found for one that is gone; for others it can just be out of reach, and `endLink` rejects. `name` is empty for a file that `isNeverSent` names, and such a file needs a passphrase.

The address in `?for=` follows `#`, so no server receives it. It is the hint for the sign-in and lets `/join` notice another account before it asks for anything. All progress of a join is read from Drive: the listed items minus those that can be opened. `SwitchAccount.tsx` and `GrantHelp.tsx` in `sharing/` are used by both `join` and `grants`.

`/open` takes the files of Drive's Open with. The `userId` in `?state=` is not a `permissionId` and cannot be compared with the member ID. So the wrong account shows in files that cannot be opened, and `userId` is the hint for signing in with another.

| Grant | My Drive | Shared drive |
|---|---|---|
| Full | `writer` on the root | `fileOrganizer` on the drive |
| Partial, category or page | `reader` or `writer` on the folder | same, to a non-member |
| Partial, file | on the file only; its page record is not shared, so the file appears without page details | same |
| Every partial member | `writer` on their own manifest | same |
| Full member's manifest | no grant of its own: reached through the root | reached through the drive |
| Share link | on the copied file | same |

`covers` never matches `_system` items for partial members, except their manifest. Removing a member deletes the root or drive permission and every direct grant found by scanning `permissionIds`. It also ends the share links they have made, as does narrowing them to a part, because their app cannot do it any more.

**Out of reach.** The device that removes somebody may not have access yet to what they added, or to the copy of a link they made. Their manifest is ended but keeps those entries, and `missingGrants` lists them and the copies of links that others have made and that are still open. So **Give access** goes on offering them, and the `links-expiry` job ends such a link as soon as its copy can be opened. The dialogs for removing somebody and for deleting the household count them and offer to give access first.

**Access from around.** A permission that comes from a folder around the household cannot be deleted on the household. The step then rejects (`isFromAround`), the member stays in the roster, and the dialog links to that folder.

**Deleting a household.** `permissions.list` is asked for every item that others can open, and all but the owner lose their access, also what was given in Google Drive itself and links for anybody. Only then does the folder go to the trash, because an item in the trash stays open to them.

**Order of steps.** An invitation shares first, silently, and lets the last share send the email, so nobody is told of something that Google then refuses. The ID of the manifest is chosen before, because the email has to name it. Only the answer of Google tells the member ID. Then come the roster, the activity file and the manifest. A change takes access away before it gives any, and writes the roster last. After a failure in between, repeating the same step finishes it, and the `drift` job makes what a member still lacks.

**Drift.** `drift/classify.ts` compares the `permissionIds` of the cached items with the roster, and only what does not fit is asked for with `permissions.list`. Somebody may have access who is not meant to, a member may lack it, or a folder may have limited access. A person who owns an item or a folder around it is always meant to have it. What is accepted and belongs to no person is a `drift:` entry of `vault.json.dismissed`.

**Roster writes.** A member is one register, so a device that is behind could write an old copy back. `editRoster` therefore reads `access.json` again first, unless there is no connection, and `patchMember` changes only somebody who is still there. Two changes to one person in the same moment still leave the later one.

**Roster keys.** Besides a `permissionId`, a key can be `legacy:<uuid>` for a designee without access or `pending:<uuid>` for somebody whom Google did not let Deedbox add to the shared drive. The `drift` job gives the latter their real key once they are in the drive. A designee who is removed gets a `legacy:` key again. Accepting somebody whom Google Drive lets in moves an entry with their address to their real key. Taking access away also ends the share links that were made for that person.

With the `drive` scope, `missingGrants` is always empty and `/join` opens the household without a Picker step.

**Shared drives.** Full access is membership of the whole drive, and everyone already in the drive can read the vault, `_system` included. So the creation wizard (`vault/sharedDrive.ts`) lists the permissions of the drive, or of the picked folder when that is refused. It shows who already has access, asks the person to confirm that they all get Full access and that the drive is used only for Deedbox, and passes them to `createVault` as members. The Full invite dialog says that access covers the whole drive. The `drift` job compares drive membership with the roster.

**What an event says.** The title and notes of the reminder and the name of its record, covered like the texts for an AI service: no sensitive value, account number or coded line. A record with sealed values counts as locked on every device, or an unlocked and a locked one would overwrite each other. Its events say only the type of the record, and the title when it is one of the registry. While any record has sealed values, `hideLong` covers the texts of all others. A reminder in Passwords only says that there is one.

**Calendars of people who lost access.** Reminders live in each person's own calendar, so nobody else can remove them. At start, before any vault opens, the `calendar` feature checks each `prefs.calendars` entry. It does so again whenever a vault opens or closes. If the vault root is gone or this person's role is no longer full, a banner offers to delete that calendar. The dialogs for deleting a household and for removing or narrowing a member say that the other person's calendar mail stops when they next open Deedbox. Leave household calls `removeCalendar` before it drops the household from `prefs.json`, and stops when that fails.

**Losing access.** `shell/households.ts` watches `seemsLost` of the open household and asks Drive before it does anything. If nothing is left, it shows "Household not found" with the name and calls `forgetHousehold`. A full member who was narrowed goes on as a partial one, from an empty cache. The cache stays only when it holds changes that never reached Drive. The owner cannot lose access; when their folder is gone, a banner lets them close the household.

**Marks of removal.** The app of an owner trusts `removed` only for the folder of the record that says it and for what is in it. Otherwise somebody who may edit one record could have the owner's app trash anything.

**Leaving.** Full and partial members leave from Settings. Drive goes on listing the household until the owner removes them, so `prefs.ui['left.<vaultId>']` marks it. `findVaults` returns it with `left: true`; the shell and the switcher do not offer it. Following the invitation link again removes the mark (`markReturned`), and so does opening the household on a device without a copy. The other devices of the person drop their copy at the next start, unless it is the household they opened last.

### Legacy access

```ts
// app/src/legacy/designee.ts
designeeOf(v): Designee | null;  hasAccess(designee): boolean;  reviewIsDue(v): boolean;  // from 12 months after `confirmedAt`
nameDesignee(v, { name, email, pageId }): Promise<void>;  removeDesignee(v): Promise<void>;  agree(v, change): Promise<void>;
// app/src/legacy/kit.ts
makeKit(v, o: { sensitive: boolean; onProgress? }, signal?): Promise<Blob>;               // saves the Family summary first
```

Naming somebody changes the roster only: no permission, no invitation, no mail. Another address starts the arrangement anew, and another name or another wait makes the kit out of date (`kitPrintedAt` is null again). The kit is a download and is never saved to the household. When the designee has a record, each confirmation sets a yearly reminder on it, with an ID derived from the vault ID.

## 11. Security

### Content security policy

Generated by `scripts/csp.ts`, placed directly after `<meta charset>`. App policy (public build):

```
default-src 'none'; base-uri 'none'; form-action 'none';
script-src 'self' 'wasm-unsafe-eval' https://accounts.google.com/gsi/client https://apis.google.com/js/api.js https://apis.google.com/_/scs/ 'sha256-<import map>';
style-src 'self'; font-src 'self' blob:; manifest-src 'self'; worker-src 'self' blob:;
img-src 'self' blob: data:;
connect-src 'self' https://www.googleapis.com https://oauth2.googleapis.com/revoke https://accounts.google.com/gsi/
  https://api.anthropic.com https://api.openai.com https://openrouter.ai https://huggingface.co https://*.hf.co;
frame-src https://accounts.google.com/gsi/ https://docs.google.com
```

- `VITE_GMAIL_IMPORT=on` adds `https://gmail.googleapis.com`; `VITE_AI_ENDPOINT` adds its origin.
- `main.ts` appends a second `connect-src` policy, `narrowedPolicy(options, provider)` from `scripts/csp.ts`, limited to `'self'`, Google and the hosts of the provider named in `localStorage['deedbox.ai']`. With no provider, AI hosts are closed.
- AI hosts are shown as they stand from M3 on (`ai/hosts.ts`, section 9).
- Every host in the app policy and every scope the app requests must appear in the built `/privacy/` page as code, written in full (`https://www.googleapis.com`), and the page must name no other as code. `check:dist` compares them. It finds scopes in the bundle by their short names (`drive.file`), so each must be written out in one string.
- Site pages: `default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self'; media-src 'self'; font-src 'self'; connect-src 'self'; manifest-src 'self'; base-uri 'none'; form-action 'none'`. `/unlock/` has `connect-src 'none'`.
- Allowed console reports: the two blocked inline styles of Google Identity Services and Picker.

### App lock

```ts
// store/cacheKey.ts
export interface LockRecord { credential: string; salt: string; kind: 'key' | 'screen'; minutes: number; away: boolean }
export interface CacheLock {
  get(): Promise<LockRecord | null>; isOpen(): Promise<boolean>;      // whether this tab can read the cache
  turnOn(record: Omit<LockRecord, 'kind'>, secret: Bytes | null): Promise<LockRecord>;
  open(secret: Bytes): Promise<void>; turnOff(secret: Bytes | null): Promise<void>;
  change(choices: Pick<LockRecord, 'minutes' | 'away'>): Promise<LockRecord | null>;
}
// lock/appLock.ts
export const appLock: Signal<AppLock | null>;                         // set by boot.ts before anything is read
export interface AppLock {
  record: ReadonlySignal<LockRecord | null>;                          // null while it is off
  state: ReadonlySignal<'locked' | 'open' | 'closing' | 'held'>;
  passkeys: Passkeys; turnOn(passkey, secret); change(choices); turnOff(); lock(); unlock(); forget(); watch(): () => void; reset();
}
```

- `kind` is `key` where the browser gets a secret from the passkey. The cache key is then stored only under it. It is `screen` elsewhere: the app asks for the passkey, but the key stays in the browser, and the texts say that this is not encryption.
- `lock()` puts the lock screen in place of the shell (`closing`), gives forms half a second to save, and loads the page again. While something would be lost (`held`), it waits and can be unlocked in place. Such work prevents `beforeunload`; `whileWorking` in `core/unsaved.ts` does that for the time of a promise.
- A form that keeps what is typed to itself says so with `useUnsaved` (`ui/useUnsaved.ts`). `FormDialog` does it by itself, except with `secret`, for a passphrase or a key: such a dialog closes. While there is something of that kind, `lock/setAside.ts` does not replace the shell but hides it, `inert` and with its dialogs closed, and brings all of it back after unlocking.
- The lock screen shows nothing about the household or the person.
- Tabs talk over the channel of the cache: `locked`, `lock-changed`, `touched` and `in-sight`. A touch in one tab counts for all.
- Losing the passkey means `forget()`: everything on the device is wiped, as at a sign-out, and the household comes back from Drive.

### Keys and envelopes

| Purpose | Derivation | Stored |
|---|---|---|
| Cache key | random AES-256-GCM | non-extractable in `session`, with a copy wrapped by another non-extractable key for App lock to take; or wrapped by HKDF-SHA-256 of the PRF output, info `deedbox/cache/v1` |
| Field key | random, wrapped by PBKDF2-HMAC-SHA-256 of the passphrase (600,000) and by HKDF-SHA-256 of the recovery code, info `deedbox/recovery/v1` | `vault.json` `locks` |
| Share file | PBKDF2-HMAC-SHA-256, 600,000, fresh salt | nowhere |

```ts
export interface LocksConfig { v: 1; kid: string;
  pass: { iter: number; salt: string; iv: string; wrapped: string };
  recovery: { salt: string; iv: string; wrapped: string };
  previous?: Record<string, { iv: string; wrapped: string; retiredAt: string }>;   // key ID -> older field key, wrapped under the current one
  off?: true }                                  // turned off; the keys stay for what is still sealed
```

A new field key is used only after `docs.settled` has confirmed `vault.json`, so two people who set one up at once end with one key. An older key stays in `previous` for good, because a device that was offline for any length of time can still send a value sealed with it. A register sealed under a previous key is readable and the `seal` job reseals it.

Turning locked fields on must leave no plaintext in the vault: page records, account numbers, extraction files, and the saved Family summary, which is regenerated with locked values printed as "Locked". The older revisions of every file rewritten are deleted. The `seal` job does the same for each record it seals later. Setup says that ZIPs and PDFs already downloaded are not affected.

- The recovery code is 160 random bits in the signs of `core/dbx.ts`, eight groups of four, and a ninth group that is their checksum.
- The plaintext of a value is its canonical JSON, filled with spaces to a multiple of 64 bytes.
- A resealed register keeps its author and gets a time 1 ms later. It wins over the plain one, and any later edit wins over it.
- `vault.json.sealing` names each file whose older revisions still have to go, with the time of the mark. It is written before the first file is, so an interrupted run is finished by any device of a full member. Revisions are deleted only two rechecks after the mark, when every device that was at work has seen it.
- A sealed value is opened to be stored again only in the document that `model.recordIds` names for its record. Whoever can edit another record could otherwise put it there and have it opened.
- Turning off sets `off` and puts the values back, except in records in the trash. The keys stay, because such a record can come back, and a value sealed on a device that was offline may still come. So setting up anew takes the old key into `previous`. It drops it only when the person says that both the passphrase and the sheet are lost.
- Turning on again uses the key only after `docs.settled` too, and every open tab gives it up until then. Whoever loses against a change of somebody else hears of it, also about a passphrase.
- `vault.json.unlocked` has the key ID that each member last unlocked with. When one of them is no longer a full member and that key is still in use, the app suggests a new one.
- `vault/fieldLockState.ts` has what every screen asks (`locksOf`, `isKnownOutside`). `fieldLockKeys.ts`, `fieldLockSetup.ts` and `seal.ts` are loaded only by a household that uses them.

`core/crypto.ts` provides `randomBytes`, `deriveKey(passphrase, salt, iterations)`, `hkdfKey`, `seal(key, bytes, aad?)`, `open(key, sealed, aad?)`, `wrapKey`, `unwrapKey`, `b64url`. Passphrases are NFC-normalised. The `.dbx` format is in decision 0020 and implemented once, in `app/src/core/dbx.ts`, imported by the app and `/unlock/`:

| Offset | Length | Field |
|---|---|---|
| 0 | 4 | `DBX1` |
| 4 | 16 | salt |
| 20 | 4 | iterations, big-endian; accept 600,000 to 5,000,000 |
| 24 | 12 | IV |
| 36 | rest | AES-256-GCM of `uint32 length, JSON {name,type,size}, bytes`; additional data = bytes 0 to 35 |

### Other rules

- Tokens and AI keys never reach storage, logs, errors or exports.
- Document text is untrusted: rendered as text, wrapped in `<document>` tags for models, and models get read-only tools.
- Previews render through pdf.js canvas or an `<img>` with a blob URL. SVG and HTML files are download only.
- Links from records allow `http`, `https`, `mailto` and `tel`.

## 12. Interface foundation

`ui/` components, all with labels, focus states and keyboard support: `Button`, `IconButton`, `Icon` (inline SVG set), `Field` (label, help, error wiring), `TextInput`, `TextArea`, `Select`, `Checkbox`, `RadioCards` (one choice of a few, each with an explanation), `DateInput`, `Combobox`, `Dialog`, `ConfirmDialog`, `Menu` (popover), `Tabs`, `Toast`, `Banner`, `Card`, `EmptyState`, `Spinner`, `Progress`, `SortableList` (drag and move buttons), `FormDialog` (stays open when saving fails; `back` replaces Cancel in a later step), `StickyFooter` (buttons at the end of a long screen; toasts stay above it), `Dropzone`, `Avatar` (monogram), `Badge`, `Masked`, `Logo` (the lockup from `brand/logo.svg`, in the colour of the text).

- Tokens: colour roles (`--bg`, `--surface`, `--text`, `--muted`, `--line`, `--accent`, `--danger`, `--warn`, `--ok`), spacing 4 to 48 px, type scale, radius, shadow. Contrast at least 4.5:1 in both themes.
- Layout: left rail from 900 px; below that, a bottom bar with Home, Search, Add, Ask, More.
- `attempt(work, failed?)` from `shell/attempt.ts` runs what a click started and tells about a failure in a toast. `prefsOf(app)` from `vault/privateStore.ts` gives the preferences of the person.
- `openDialog(load, props): Promise<Result | null>`, `confirm(options): Promise<boolean>`, `toast(message, { action? })` come from `shell/`: the first two from `dialogs.tsx`, the last from `toasts.tsx`.
- `formatBytes` counts in units of 1024, as Drive does. A name that becomes the name of a download or of an entry in a ZIP passes through `safeFileName` from `core/fileName.ts`.
- `useHouseholds()` from `shell/households.ts` lists, opens and creates households. `create(name, { parentId, members })` makes one in a given folder, and `startCreating()` shows the form, also from an open household. A feature that switches household uses it.
- `<SignedIn>` from `shell/SignedIn.tsx` asks for a sign-in only. A screen with `needs: 'none'` that is about the person, such as Settings, wraps itself in it.
- `locales()` from `i18n/messages.ts` lists the languages of the build. Settings offers a choice when there is more than one.
- `launch` from `shell/launch.ts` holds what Drive's Open with or New menu asked for. The shell handles `create`; `open` stays in the signal until a feature takes it: `checks` for its own files, `grants` for all others.
- `OfflineMark` from `offline/OfflineMark.tsx` takes a `fileId` and stands beside each document that this device can show offline. The signal behind it is `onDevice` in `offline/copies.ts`.
- `applyUpdate` takes the focus from the active field and waits half a second before it reloads. So a form that saves when a field loses the focus loses nothing.
- Every screen has one `h1`, a document title and moves focus to the `h1` on navigation.
- Service worker: `app/src/sw.ts`, built separately, with two injected lists of `[url, integrity]`. The shell (page, entry, `boot.ts`, their static imports, stylesheet, icons, manifest) is cached at install. Assets under `/app/vendor/` and lazy chunks are cached on first use, or all at once, apart from text recognition, when the `offline` feature sends `keep` after a household has opened. Both are checked against their hash, and the hash is part of the cache key. Messages: `{ type: 'activate' }` and `{ type: 'keep' }`. Shared files go to `deedbox-incoming` (section 6), never to Cache Storage.
- Share target: `POST /app/share` (manifest `share_target`) is answered by the service worker, which stores the files and redirects to `/inbox/shared/<id>`. In place of the ID stands `too-large`, `empty` or `failed` when it kept nothing. The screen belongs to `features/intake`. Any website can post there, so it adds nothing before the person agrees. A share is dropped after a day, by the worker at a navigation while nobody has signed in, and by the feature afterwards.
- `app/twa/twa-manifest.json` is the description of the Android package. Its list of accepted files has only MIME types, because Android refuses file endings there.

## 13. Tests

| Level | Runner | Scope |
|---|---|---|
| Unit | Vitest, Node | Pure logic: merge properties, dates, validators, scopes, score rules, prompts |
| Integration | Vitest, Node, `fake-indexeddb` | Real clients, docs, feed, ops and jobs against `fake-google`, with several people |
| Interface | Vitest, Chromium (`*.ui.test.ts`, `*.ui.test.tsx`) | Components and shell screens: keyboard, focus, layout, axe in both themes |
| End to end | Playwright, built `dist/` | Whole flows, CSP, service worker, accessibility |
| Contract | Vitest, opt-in | The fake's contract suite against a real account |

`openDevice(google, user, { clock })` in `app/test/device.ts` gives an integration test the real clients and cache of one signed-in person. `testClock().advance(ms)` runs what is due.

Gate: 90% lines and 85% branches over `app/src/**/*.ts`, `registry/**/*.ts`, `scripts/csp.ts`, excluding `*.tsx` and the browser-only files below, which are listed one by one in the Vitest configuration. The report prints coverage per directory.

| Excluded | Covered by |
|---|---|
| `main.ts`, `boot.ts`, `core/spawnWorker.ts`, worker entry points | `foundation/first-run`, `foundation/security` |
| `sw.ts` | `foundation/shell`, `offline/offline`, `intake/share-target` |
| `google/gis.ts`, `google/picker.ts` | `foundation/session`, `sharing/join` |
| `ai/providers/chrome.ts`, `ai/providers/webgpu.ts` | `ai/on-device` |

### Fake Google

```ts
// fake-google/index.ts
export class FakeGoogle {
  constructor(o?: { now?: () => number });
  user(email: string, o?: { name?: string; canCreateDrives?: boolean; workspace?: boolean }): FakeUser;
  handle(r: Request): Promise<Response>;                        // all hosts, including loader scripts and popups
  fetchFor(u: FakeUser, scopes?: string[], app?: string): typeof fetch;   // Vitest
  token(u: FakeUser, scopes: string[], ttlSeconds?: number, app?: string): string;
  files: ReadonlyMap<string, FakeFile>;                         // inspection
  grant(u: FakeUser, fileIds: string[]): void;
  outbox: SentMail[];                                           // sharing notifications
  calendars(u: FakeUser): FakeCalendar[];
  deliverMail(u: FakeUser, m: FakeMail): void;                  // Gmail
  fail(match: (r: Request) => boolean, response: Response | 'network', times?: number): void;   // default: once
  delay(match: (r: Request) => boolean, ms: number): void;
  hold(match: (r: Request) => boolean): () => void;             // until the returned function is called
  expireTokens(u: FakeUser): void;
  requests: { method: string; url: string }[];
}
// fake-google/server.ts
export function startFakeServer(): Promise<{ proxy: string; use(g: FakeGoogle): void; blocked: string[]; route(host: string, h: (r: Request) => Promise<Response>): void; close(): Promise<void> }>;
```

- The server is TLS with a key made by `openssl` at start, behind a CONNECT proxy. Contexts use `proxy` and `ignoreHTTPSErrors`. Allowed hosts: Google's, plus those added with `route()` for AI providers. A refused host lands in `blocked`, and each test ends by asserting that `blocked` is empty.
- `/gsi/client` and `/js/api.js` return stubs. The token client opens a real popup at `accounts.google.com`, where the test chooses an account and scopes. The Picker stub renders a real list in a `docs.google.com` frame and calls `grant`.
- Behaviour modelled beyond the discovery documents: per-user, per-app grants; lists that silently omit; 403 and 404 forms; inheritance of permissions; owner-only trash; trash cascade; change logs per user and per drive; `removed` on loss of access; moving `headRevisionId`; revisions and Keep Forever; resumable sessions with 308; 409 on reused IDs; tag limits; expiry rules by account kind; app-data isolation; event ID rules; recurrence text stored as sent, and `events.instances` expanding the rule forms the app sends; `fullText contains` over file content by whole token; list pagination; `files.copy` and shortcuts; reads with an API key and no token; limited-access folders; shared-drive rules (only organisers add members, `canShare` for content managers, sharing with non-members allowed or refused per drive); ACL-only visibility for tokens with the `drive` scope; a GIS `revoke` that reports success when its request was blocked.
- A request with a method, parameter, field or body property that Google does not have makes `handle` throw. Behind the server it lands in `blocked`.
- Grants, tags and app data belong to a person and an app. `app` names another Cloud project than the build under test, for files that its Picker has not granted. `fetchFor` signs only requests that carry no token.
- `delay` and `hold` keep a request back before it is carried out, so an abort in that time leaves nothing behind. A `'network'` fault on an upload session keeps whole 256 KiB chunks of the first half, so a resume has something to find.
- An address that ends in `.invalid` is shared with and still answers 400, like an address that mail cannot reach.
- The popup lists every account of the fake as a button with its address, then asks for the missing scopes with one checkbox each, `Continue` and `Cancel`. The browser context remembers accounts in a cookie. `login_hint` skips the list only for one of those. `accounts.google.com/ServiceLogin?continue=` signs a context in for `drive.google.com`.
- `use()` clears `blocked` and the hosts added with `route()`.
- Google documents that `keepForever` cannot be set back to false; only deleting the revision clears it. The fake answers 400.
- The contract suite in `fake-google/contract/` runs against a real account when `DEEDBOX_LIVE_TOKEN`, `DEEDBOX_LIVE_TOKEN_2` and `DEEDBOX_LIVE_EMAIL_2` are set.
- `drive.google.com/file/d/<id>/view` is a minimal page that applies the permission check, signed in or not, and offers the download.
- `calendar.google.com` is a minimal page that lists the events of the calendars that apps have made for whoever is signed in.

### End-to-end harness

- Fixtures in `e2e/support/fixtures.ts`: `google`, `person(email)` (a new browser context that can sign in), `seed(person, vaultSpec, { as? })`, `advance(ms)` (moves the fake's clock and `page.clock` in every open context together, once no request is under way), `me` (Sam Rivers; `page`, `context` and `app` are his), `app` (page object with `open`, `goto`, `signIn`, `google`, `openMenu`, `signOut`, `axe`), `site` (the served build, with `read`, `replace` and `restore` for one file), `chapter(title, body, page?)`, `picture(name, { page?, docs?, of? })`, `cut(body)`, `film(page, name)`, `stopFilming(page)`, `allowErrors(...patterns)`, `load(path)` (a module of the app in Node, through Vite for its glob imports), `inPage(path)` (a module of the sources in `page`, with its workers and styles, for code that no screen uses yet; a module with only a default export gives that export).
- `chapter` is `test.step` in normal runs. Under `playwright.report.config.ts` it also shows a chapter card and saves a screenshot. So report flows are ordinary specs tagged `@report`, run by `pnpm report` with `bypassCSP: true`, writing `report/<spec path>/<person>.webm`, `NN-<name>.png` and `flow.json` (title, videos, and chapters with their start in seconds and their pictures). A spec holds at most one such flow. `page` of a chapter names the screen it happens on, where the card shows.
- `pnpm docs:media` builds both `dist/` and `dist-full/`, then runs the flows tagged `@report` or `@docs` under `playwright.docs.config.ts` with `DocsRecorder` (`e2e/support/docsRecorder.ts`), which maps each spec to its guide and writes into `site/content/media/<guide>/`; a spec has at most one such flow. Each kind of flow runs in a light and a dark project: `docs` on the desktop, `docs-phone` (`@docs-phone`, a Pixel 7 at device scale 2), `docs-selfhosted` (`@selfhosted` and `@docs`, on `dist-full/`) and `docs-extension` (`@extension` and `@docs`). The light project films the flow without cards, holds each chapter for at least 4 s, and takes the pictures that have a `docs` name as `<docs>-light.webp`, cropped to `of` if given and ending 16 px below the last content of `of` when more than 48 px of it would be empty, after it has dismissed the toasts; the dark project takes them again as `<docs>-dark.webp` without filming. Each run replaces only the files of its own theme. A flow with chapters gets a video: from the WebM of each chapter's screen, ffmpeg (`FFMPEG` names another executable) makes `<flow>.mp4` (H.264, `yuv420p`, 15 fps, `+faststart`, no audio), leaving out what ran inside `cut`, holding the frame of a screen that was filmed late or closed early, and cropping the grey around a window smaller than its film, such as the extension's popup; the chapter titles become the captions `<flow>.vtt`, in step with the cuts, and the first named picture after the first chapter, taken of the whole window, is the poster `<flow>.webp`. A page that the fixtures did not open is filmed with `film`, and `stopFilming` keeps the film of one that is about to close. Chromium encodes the WebP files. The media is committed; run it again when a screen changes.
- `app/test/seed.ts` builds vaults in the formats above and is used by both runners. `as: 'full' | 'partial-view' | 'partial-edit'` seeds the vault under another owner and opens it as a member with that role. Every feature with screens of its own has one integration test per role.
- Chromium starts without `--disable-popup-blocking`. Every spec fails on an unexpected console error. Chromium prints each failed answer, so a 401 from `www.googleapis.com` and a 404 for a Drive file are expected; so are the inline styles of Google's two libraries that the policy blocks. A test that provokes another error names it with `allowErrors`.
- Projects: `desktop`; `mobile` (Pixel 7, `@mobile`); `selfhosted` (`dist-full/`, `@selfhosted`: Gmail, `drive` scope); `extension` (`dist-meta/extension` in a persistent full Chromium, because the headless shell runs no extensions, `@extension`; `DEEDBOX_CHROMIUM` names another executable); `webkit` (`@smoke`, main and tags only, service workers blocked).

### Platform checks

```ts
// app/src/checks/probe.ts. A `*.probe.ts` file has a list of these as its default export
export interface Probe {
  id: string; decision: string;                 // '0004'
  title: () => string; about: () => string;
  needs?: { calendar?: true; vault?: true; input?: () => string; shared?: true; person?: true };   // none: automatic
  run(c: ProbeContext): Promise<ProbeResult>;   // called inside the click
  questions?: readonly { id: string; text: () => string; hour?: () => string }[];
  cleanup?(c: ProbeContext): Promise<void>;     // after the last answer or Clean up, never straight after run
}
export interface ProbeResult { outcome: 'confirmed' | 'refused' | 'waiting' | 'failed'; detail: string; data?: Json; link?: string }
export interface ProbeContext {
  app: App; vault: OpenVault | null; input: string; shared: string;
  state: Json; keep: (state: Json) => Promise<void>; folder: () => Promise<string>; signal: AbortSignal;
}
```

- `checks/all.ts` collects every `*.probe.ts`, so a feature adds a probe beside its code. Its texts go into `checks/messages.en.ts`.
- `checks/runner.ts` keeps `{ folderId, rows }` in `prefs.json` under `ui['checks']`: the outcome, the redacted answer, the person's answers and `state` of each probe, so a waiting row survives a reload. A probe calls `keep` as soon as it has made something that nobody could find again, such as a calendar.
- With questions, a probe returns `waiting`. All yes confirms, a single no refuses, and the last answer starts the clean-up. `hour` asks for an hour with the yes.
- `folder()` makes "Deedbox checks" at the first call. It is deleted for good, without the trash, when the last row with something in it is cleaned up.
- `needs.person` marks a probe that opens a window or waits for a step elsewhere, `needs.shared` one that runs where another person's link opened `/checks?shared=<file ID>`.
- `redact.ts` removes addresses, links, IDs, names and what was typed before anything is stored, and again from the copied report.
- Each probe is tested beside it, against the fake in the confirmed and the refused form. `docs/platform-checks.md` has a row for every "Live check" and "Device check" line in the decisions, naming the probe or the manual step, and a unit test compares it with the decisions and the probes.

## 14. Build, CI and release

| Command | Does |
|---|---|
| `pnpm dev` | Vite for the app with the test project's IDs |
| `pnpm dev:fake` | The same, in a browser wired to the fake, with a seeded vault |
| `pnpm build` | Assets, app, site into `dist/`; release notes of a tagged version, `extension/` unpacked and `deedbox-extension.zip` into `dist-meta/` |
| `pnpm build:full` | The app with every optional capability on and client, key and app IDs that are not the publisher's, into `dist-full/` |
| `pnpm typecheck` | Every TypeScript project: scripts and fake, registry, app, workers, app tests, site, extension, e2e |
| `pnpm lint` | oxlint with type information, then `check-imports.ts` |
| `pnpm test`, `pnpm test:int`, `pnpm test:ui` | Unit, integration and interface tests. `pnpm test:coverage` runs all three with the gate, so it needs Playwright's Chromium |
| `pnpm e2e` | Playwright against `dist/` |
| `pnpm verify` | `format:check`, `lint`, `check:names`, `typecheck`, `test:coverage`, `build`, `build:full`, `check:dist`, then `e2e` without the `webkit` project |
| `pnpm report` | Records the report flows |
| `pnpm docs:media` | Records the pictures and videos of the guides into `site/content/media/`; needs ffmpeg |
| `pnpm test:contract` | Contract suite against a real account (`fake-google/**/*.live.test.ts`) |
| `pnpm release` | Version, changelog, release commit |

`dist/`: site at the root, `/app/`, `/docs/`, `/privacy/`, `/security/`, `/changelog/`, `/unlock/`, `404.html`, `sitemap.xml`, `search.json`, `CNAME`, `.nojekyll`, optional `/.well-known/assetlinks.json`. Third-party licences are at `/app/vendor/notices/notices.txt`; files that are not npm code also have theirs in their own folder. The extension zip and release notes go to `dist-meta/`.

`scripts/build.ts` runs every `scripts/assets/<name>.ts` (`export default (outDir: string, cacheDir: string) => Promise<void>`), which writes to `/app/vendor/<name>/`. Downloads go to `.cache/assets` and are verified by SHA-256. A new large asset gets a file there, which writes the verbatim licence into every folder it fills. The folder is also named in `scripts/assets/notices.ts`.

`check:dist` asserts: a CSP in every page, no inline script or style, no third-party script outside `/app/`, internal links resolve, the privacy page matches the hosts and scopes, every folder in `/app/vendor/` has a licence file and is named in the notices, the public bundle contains neither `gmail.readonly` nor `gmail.googleapis.com`, and `dist-full/` contains its own IDs and none of the defaults. `check:repro` builds twice and compares bytes (main only).

`ci.yml`:

| Job | Steps |
|---|---|
| `check` | pull requests and tags: checkout (full history), `pnpm/setup`, commit check (PR), format, lint, names, types, tests with coverage, `build`, `build:full`, `check:dist`, upload the outputs |
| `e2e` | needs `check`; checkout, install, Chromium, download outputs, projects `desktop`, `mobile`, `selfhosted` and `extension` with 4 workers; `webkit` on tags; traces on failure |
| `main` | push to `main` only: `scripts/tested-tree.ts`, then `check:repro` and the `webkit` project; `pnpm verify` first if the tree was not tested |

`tested-tree.ts` finds the merged pull request of the commit through `gh api`, compares the tree hash of its head with `HEAD^{tree}`, and checks that `check` and `e2e` succeeded there. The ruleset requires branches to be up to date, so after a rebase merge the trees are equal.

Triggers: `pull_request`, push to `main`, `workflow_call`. Superseded runs cancel. `permissions: contents: read`; `main` adds `pull-requests: read` and `checks: read`. Only the pnpm store is cached. A pull request that changes nothing but Markdown at the root, the licence or `docs/` skips `e2e`.

`deploy.yml`: on `v*` tags, and on dispatch with the input `tag` for a rollback. A dispatch from a branch only starts the workflow again on that tag, because the environment admits tags only. Guard (ref is a version tag on `main`, required variables are set), `ci.yml`, then `deploy` (Pages, environment `github-pages`) and, on push only, `publish` (release with attested zips).

Action pins:

| Action | Version | Commit |
|---|---|---|
| `actions/checkout` | v7.0.1 | `3d3c42e5aac5ba805825da76410c181273ba90b1` |
| `pnpm/setup` | v3.2.0 | `731dfb6463bbd11c11fd0ee11fe00ed0e36d48a1` |
| `actions/upload-artifact` | v7.0.2 | `cf430e030ddbb5b0abf93d22962f4752f3646cd9` |
| `actions/download-artifact` | v8.0.2 | `9000827ccba6bdab643e8b6fd33ac0654aef8333` |
| `actions/upload-pages-artifact` | v5.0.1 | `184611a949513b20f61dfa428290541c8711cfdf` |
| `actions/deploy-pages` | v5.0.1 | `368f82528645a54fb793d4d04e342629a3f51346` |
| `actions/attest` | v4.2.2 | `1e69f48acb82d1966a394da916b4c1698aa569d6` |

### Dependencies

Exact versions. A new one needs a reason, and changes this table.

| Where | Packages |
|---|---|
| app | `preact` 11.3.0, `@preact/signals` 2.12.0, `idb` 8.0.4, `minisearch` 7.3.0, `marked` 18.4.4, `pdfmake` 0.3.16, `client-zip` 2.6.0, `pdfjs-dist` 6.5.438, `tesseract.js` 7.0.0, `tesseract.js-core` 7.0.0, `@tesseract.js-data/eng` 1.0.0, `@huggingface/tokenizers` 0.2.0, `@mlc-ai/web-llm` 0.2.89 |
| site | `marked`, `minisearch` |
| dev | `typescript` 7.1.2, `vite` 8.4.5, `vitest`, `@vitest/coverage-v8` and `@vitest/browser-playwright` 5.1.2, `fake-indexeddb` 6.2.9, `playwright` and `@playwright/test` 1.66.1, `axe-core` and `@axe-core/playwright` 4.14.1, `oxlint` 1.99.0, `oxlint-tsgolint` 7.1.2000, `prettier` 3.10.3, `ajv` 8.20.0, `git-cliff` 2.14.2, `@types/google.picker` 0.0.52, `@types/pdfmake` 0.3.6, `@types/chrome` 0.3.10, `@webgpu/types` 0.1.74, `@types/node` 24.19.5 |

## 15. Site

- `site/content/**/*.md` with front matter `title`, `section` (`start`, `guides`, `reference`, `project`), `order`, `summary`. A value that starts with `[`, `{` or `"` is JSON. The title becomes the `h1`, except on the homepage. The path is the URL: `content/docs/share-links.md` serves `/docs/share-links/`, and `content/404.md` is `404.html`. Navigation, search index and sitemap derive from it. Two pages of a section cannot have the same order. A page with `when: calendar` or `when: gmail` is left out when that build flag is off, and one with `when: drive.file` or `when: drive` belongs to builds with that `VITE_DRIVE_SCOPE`.
- `site/generated/*.ts` default-exports `() => { path, frontMatter, markdown }[]`, and the build collects them with a glob: record types from the registry, the changelog from `CHANGELOG.md`, and `/privacy/`. They run in Node without Vite, so they read the registry's JSON files. `/changelog/` exists before the first release too, because the app links to it.
- `/privacy/` is put together from `site/privacy/<topic>.md`. Each fragment has `title`, `order`, an optional `when`, and `changes: [{ date, text }]`, which together form the page's change list. Whoever adds a data flow adds or edits its fragment.
- `site/interactive/<slug>/page.ts` default-exports `{ title, body, policy? }`, where `policy: 'offline'` means `connect-src 'none'`, and `main.ts` is its script.
- The homepage and security pages are Markdown with a small set of layout classes.
- `site/content/media/<guide>/` is served at `/media/<guide>/`. A screenshot is a pair of WebP files, `<name>-light.webp` and `<name>-dark.webp`, taken at twice the CSS pixels. `![alt](/media/<guide>/<name>-light.webp)` becomes a `<picture>` whose dark source follows `prefers-color-scheme`, with the CSS size read from the WebP header and `loading="lazy"` on all but the first picture or video of a page. A fenced block with the info string `video /media/<guide>/<flow>.mp4` and a caption as its text becomes a `<figure>` with `<video controls preload="none" playsinline>`, the poster `<flow>.webp` and the captions `<flow>.vtt`. The docs index marks a guide with a video.

## 16. Supporting types

```ts
export interface VaultRef { id: string; name: string; driveId: string | null; role: 'owner' | 'full' | 'partial' }
export interface VaultFolder { id: string; name: string; pageId: string; order: number; slot: string | null; accountId: string | null; can: Capabilities }
export interface Capabilities { canEdit: boolean; canTrash: boolean; canDelete: boolean; canShare: boolean; canAddChildren: boolean }
export interface NewItem { id?: string; name: string; parents: string[]; mimeType?: string; originalFilename?: string; appProperties?: Record<string, string> }
export interface ItemUpdate { name?: string; appProperties?: Record<string, string | null>; trashed?: boolean; addParents?: string[]; removeParents?: string[] }
export interface Change { fileId: string; removed: boolean; file?: DriveItem }
export interface Revision { id: string; modifiedTime: string; keepForever: boolean; lastModifyingUser?: { displayName: string; permissionId: string } }
export interface Permission { id: string; type: 'user' | 'group' | 'domain' | 'anyone'; role: string; emailAddress?: string; displayName?: string; expirationTime?: string; inherited: boolean }
export interface NewPermission { type: 'user' | 'anyone'; role: 'reader' | 'writer' | 'fileOrganizer'; emailAddress?: string; emailMessage?: string; notify?: boolean; expirationTime?: string }
export interface PermissionUpdate { role?: string; expirationTime?: string | null }  // null clears it
export interface Feed { status: ReadonlySignal<'idle' | 'syncing' | 'waiting' | 'offline'>; rebuild(): Promise<void>; poll(): Promise<void>; ingest(items: (string | DriveItem)[]): Promise<{ found: string[]; missing: string[] }>; stop(): void }
export interface Log { append(e: ActivityEvent): Promise<void>; read(): Promise<ActivityEvent[]>; flush(): Promise<void>; clear(): Promise<void> }
export interface Overruled { fileId: string; path: string[]; mine: Register; theirs: Register }
export interface OutboxEntry { fileId: string; patch: Json; create?: NewItem; uploadedAt?: string; createdAt: string }
export interface BlobMeta { vaultId: string; md5: string; size: number; usedAt: string; critical: boolean }
export interface Locks { run<T>(name: string, fn: () => Promise<T>, o?: { ifAvailable?: boolean }): Promise<T | undefined> }
export interface Found { kind: 'date' | 'iban' | 'vin' | 'mrz' | 'swift' | 'sortcode'; value: string; start: number; end: number; warning?: string }
export interface GmailSettings { lookBack: { mode: 'years'; years: 1 | 2 } | { mode: 'range'; from: string; to: string } | { mode: 'new' }; list: { mode: 'allow' | 'block'; senders: string[] }; suffix: string; since: string; version: string }
export interface GmailRun { version: string; seenTo: number | null; seen: string[]; at: string; left: number; stopped: 'expired' | 'refused' | 'offline' | 'busy' | 'full' | 'failed' | null; mails: GmailMail[] }
export interface GmailMail { id: string; from: string; subject: string; at: string; files: { name: string; outcome: 'added' | 'known' | 'not-pdf' | 'unreadable'; fileId?: string }[] }
```

| Module | Types above that it exports | Factory |
|---|---|---|
| `google/drive.ts` | `Capabilities` `NewItem` `ItemUpdate` `Change` `Revision` `Permission` `NewPermission` `PermissionUpdate` | `createDrive(http)` |
| `google/http.ts` | | `createHttp({ fetch, clock, token, invalidate })` |
| `google/auth.ts` | | `createAuth({ config, gis, http, cache, clock, account, removeAppData })` |
| `google/picker.ts` | | `createPicker({ config, token })` |
| `core/locks.ts` | `Locks` | `createLocks(navigator.locks)` |
| `store/cache.ts` | `OutboxEntry` `BlobMeta` | `openCache(name?)` |
| `sync/docs.ts` | `Overruled` | `createDocs(deps, vaultId, items)` |
| `sync/feed.ts` | `Feed` | `createFeed(deps, vaultRef, items)` |
| `sync/log.ts` | `Log` | `createLog(deps, options)` |
| `vault/open.ts` | `VaultRef` | `openVault(app, ref)` |
| `vault/model.ts` | `VaultFolder` | `createModel(items, vaultId, me)` |
| `vault/privateStore.ts` | | `createPrivateStore(deps)` |
| `vault/formats.ts` | `GmailSettings`, `GmailRun`, `GmailMail` | |
| `registry/validators.ts` | `Found` | |

`FakeUser` is `{ email, permissionId, workspace, canCreateDrives }`. Types not listed here are private to the module that exports them.
