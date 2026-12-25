# Releasing

A version goes live when its tag is pushed, and in no other way. The reasons are in [decision 0037](decisions/0037-release-and-deploy.md).

## Make a release

1. On an up-to-date `main`, run `pnpm release`. It works out the version from the commits, writes `CHANGELOG.md` and commits both to a new branch.
2. Push the branch, open the pull request and merge it.
3. Tag the merged commit and push the tag. `pnpm release` prints the commands.

The `deploy` workflow then:

1. refuses a tag that is not on `main`, and lists every required setting that is missing
2. builds and tests that tag in full
3. publishes the tested files to GitHub Pages
4. creates the GitHub release with an archive of the site and its attestation

The archive works only at this site's address, because the publisher's Google IDs are compiled in. To host a copy, build the tagged source with your own values.

## The first release

Nothing has been released yet. The first version is `v0.1.0`, which `pnpm release` works out by itself. It runs only on an up-to-date `main`, so what is on other branches has to be merged first. Then follow the steps above.

These points of the owner's checklist must be done before the tag can go live. The rest can follow.

1. GitHub: `main` as the default branch, GitHub Actions as the source of Pages, the `github-pages` environment for `v*` tags, and the four required repository variables. Without the variables the `deploy` workflow stops at its first job and names what is missing.
2. Google: the production project with its three APIs, OAuth web client and API key, because three of the variables come from it. Set `VITE_CALENDAR` to `off`.
3. Address: the verified domain, the DNS record and the custom domain. Without them the site is published, but not at the address its Google IDs are made for, so nobody can sign in.

Afterwards submit brand verification, which needs the live homepage and privacy page.

## Go back to an earlier version

```sh
gh workflow run deploy.yml --field tag=v1.2.3
```

The same is possible on the Actions page. The run starts again on the tag, because the `github-pages` environment admits only tags. It builds and tests the old version in full and creates no new release.

An app that is older than the data refuses to write to it. If the version you leave changed the data format, households that already used it can only read until a newer version is live, so prefer a new release with a fix.

## Settings the release needs

These are repository variables (Settings > Secrets and variables > Actions > Variables), not secrets: each value is public in the built app.

| Variable | Value |
|---|---|
| `VITE_GOOGLE_CLIENT_ID` | OAuth web client of the production project |
| `VITE_GOOGLE_API_KEY` | Picker API key of the production project |
| `VITE_GOOGLE_APP_ID` | Number of the production project |
| `VITE_CALENDAR` | `on` or `off`. It must be set, so that nobody offers Calendar by accident. |
| `VITE_PLAY_FINGERPRINT` | Optional. SHA-256 fingerprints of the keys that sign the Android package, with commas between them. It publishes `/.well-known/assetlinks.json`. |

```sh
gh variable set VITE_CALENDAR --body off
```

Pull requests and local builds work without them and use placeholders.

## Owner's checklist

Only the owner can do these.

### GitHub

- [ ] Make `main` the default branch. Until then the rollback command, the Actions page button and Dependabot do not work.
- [ ] Add a ruleset for `main`: pull request required, checks `check` and `e2e` required, branch up to date before merging, no force push. Do not require signed commits, because a rebase merge drops signatures.
- [ ] Allow only rebase merging.
- [ ] Add a tag ruleset for `v*` that lets only you create, move and delete tags.
- [ ] In Settings > Pages, choose GitHub Actions as the source.
- [ ] Restrict the `github-pages` environment to `v*` tags.
- [ ] Set the repository variables above.
- [ ] Turn on private vulnerability reporting, and CodeQL's default setup.

### Address

- [ ] Verify `dortort.dev` in your GitHub account's Pages settings before you add the address, so that nobody else can claim it.
- [ ] Create the DNS record: `CNAME`, name `deedbox`, value `dortort.github.io`.
- [ ] In Settings > Pages, set the custom domain `deedbox.dortort.dev` and enforce HTTPS. The `CNAME` file in the site does not do this: GitHub ignores it when a workflow deploys.
- [ ] Verify `dortort.dev` in Google Search Console, with an account that can edit the Google Cloud projects.

### Google

- [ ] Create two Google Cloud projects, one for testing and one for production. Local development uses only the test project.
- [ ] In both, turn on the Drive, Picker and Calendar APIs, and create an OAuth web client and an API key.
- [ ] Allow `https://deedbox.dortort.dev` as an origin of the production client. Limit its API key to the Picker API and to the sites `https://deedbox.dortort.dev/*` and `https://docs.google.com/*`.
- [ ] Configure the consent screen: homepage `https://deedbox.dortort.dev/`, privacy policy `https://deedbox.dortort.dev/privacy/`, and the permissions that page lists.
- [ ] Configure the Drive integration: Open URL and New URL `https://deedbox.dortort.dev/app/`, `application/vnd.deedbox.page+json` as the default MIME type, `application/pdf`, `image/jpeg` and `image/png` as secondary MIME types, and shared drive support ticked. Without the first, Google Drive does not offer to open a record with Deedbox.
- [ ] Read the tier of `calendar.app.created` on the consent screen's scope list. Keep `VITE_CALENDAR` at `off` until it is non-sensitive or verified.
- [ ] Submit brand verification once the homepage and the privacy page are live.

### Accounts and stores

- [ ] Turn on two-factor sign-in for GitHub, the domain registrar and the DNS provider. Whoever controls one of them controls the app that everyone runs.
- [ ] Run the app's Platform checks with two personal accounts and one Google Workspace account, and record the results.
- [ ] Publish the browser extension as [its store notes](../extension/STORE.md) say. The key of the store goes into the app, so the app is released first.
- [ ] If you want an Android package, follow [Publishing the Android package](play-release.md).
