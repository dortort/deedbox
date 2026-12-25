# Contributing

Thank you for helping. For anything larger than a small fix, open an issue first, so that nobody builds something that does not fit.

## Before you start

Read [the architecture](docs/architecture.md). It is the contract between the parts, down to exported names. The [decisions](docs/decisions/README.md) say why things are the way they are. If your change contradicts either, change the document in the same pull request, in a `docs:` commit of its own.

[The README](README.md) shows how to run the app. `pnpm verify` runs every check a pull request must pass. Run it before you push. It needs the test browser: `pnpm exec playwright install chromium`.

## Rules

- Write the test first for syncing, permissions and anything that deletes. A test must fail without the change it covers. Never skip or weaken a test to get a green run.
- Comments say why, not what.
- Text that people see goes in `messages.en.ts`, never in a component. The interface uses these names: Filing suggestions, Share links, Family summary, Readiness score, Ask. `pnpm check:names` refuses names that belong to other products. To add one to its list, run `node scripts/check-names.ts --hash "the name"` and add the result to `scripts/check-names.ts`.
- Real personal data never goes into the repository, tests and screenshots included.
- A new dependency needs a reason in the pull request. Versions are exact, and a version must be a day old before pnpm accepts it.

## Commits

Write [Conventional Commits](https://www.conventionalcommits.org): `type(scope): subject`, in the imperative, in lower case, without a full stop. Types are `build`, `chore`, `ci`, `docs`, `feat`, `fix`, `perf`, `refactor`, `revert`, `style` and `test`. Add a body only when the reason is not obvious. The changelog is made from `feat`, `fix` and `perf` commits, so write those subjects for the people who use Deedbox. Use `build`, `test` or `chore` for tooling. Commits with the scope `fake-google`, `scripts`, `e2e`, `ci` or `foundation` never appear there.

Keep each commit small, with its tests passing. Pull requests are merged by rebase, so your commits land as you wrote them.

### Sign-off

Sign off every commit with `git commit --signoff`. The line it adds certifies the [Developer Certificate of Origin](https://developercertificate.org): that you wrote the change or have the right to submit it under this project's licence. `pnpm check:commits` looks for it. The repository's owner and bots are exempt.

## Working at the same time

Several people, or several agents, often work on one milestone at once, each in a separate worktree:

```sh
git worktree add .worktrees/my-topic -b my-topic
```

This works because every file has one owner at a time:

- Each piece of work lists the paths it owns before it starts. Two pieces that run at the same time never own the same path. Tests belong to the owner of the file they test.
- Edit only what you own. Features do not import each other. They meet in the slots, actions and query strings that the architecture defines.
- A file that nobody owns is a foundation file: shared contracts, configuration, `package.json` and the lockfile. If one must change, stop and put that change and its test in one commit scoped `foundation`, for example `feat(foundation): add a slot for banners`. It lands on the shared branch first, and everyone rebases on it. Do not work around a missing contract in your own files.

## How to add things

The build finds new files by their place and name, so none of these needs a central list.

**A feature.** Create `app/src/features/<name>/feature.ts` that default-exports `defineFeature({ id: '<name>', ... })`, with its messages beside it in `messages.en.ts`. Load screens with `import()`, because every `feature.ts` runs at start. Put end-to-end tests in `e2e/specs/<name>/`. See [feature registration](docs/architecture.md#4-feature-registration).

**A record type.** Add it to its category's JSON file in `registry/`, with its fields, the documents it expects and its reminder rules. IDs read `<category>.<name>` and never change once released, because they are stored in people's Drives. See [the registry](docs/architecture.md#registry).

**An institution.** Add its name, aliases, country and website to `registry/institutions.json`, in the order of the names. Add a phone number only when you have read it on the institution's own site as its line for existing customers, and give that page in the pull request. Where the site refuses to be read, a regulator's or a government's page will do. A head office, a sales line or an emergency line is not that number. Without one, leave `phone` out: people call these numbers after a death or a theft, so a missing number is better than a wrong one.

**A platform check.** When code relies on behaviour of Google or a browser that a test cannot prove, add a probe beside that code as `<name>.probe.ts`. See [platform checks](docs/architecture.md#platform-checks).

**A guide.** Add `site/content/docs/<name>.md`. Its path is its address, and the navigation and search come from its front matter:

```yaml
---
title: Share links
section: guides
order: 300
summary: Send one document to someone outside the household.
---
```

Sections are `start`, `guides`, `reference` and `project`. Add `when: calendar` or `when: gmail` if the page is only true of builds with that capability, or `when: drive.file` or `when: drive` if it is only true of builds with that scope.

**A host, a permission or another data flow.** Add or edit a file in `site/privacy/`, and add a dated entry to its `changes`. Write each address and each permission in full, as code: `` `https://www.googleapis.com` ``. `pnpm check:dist` compares them with what the app can reach and asks for, and fails on a difference in either direction. Mention other addresses as links, not as code.

**A large file for the app**, such as a model or a worker. Add `scripts/assets/<name>.ts`, which writes to `/app/vendor/<name>/`. Keep downloads in the cache folder it is given, and check their SHA-256.
