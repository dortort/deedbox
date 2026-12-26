<h1>
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="brand/logo-reversed.svg">
    <img src="brand/logo.svg" alt="Deedbox" width="275" height="80">
  </picture>
</h1>

A household records vault that keeps everything in your own Google Drive.

Deedbox is a static web app. It creates a folder in your Drive and keeps one record for each policy, home, vehicle or person, with the documents that belong to it. Your browser talks to Google directly. The publisher runs no servers and holds no user data.

Every feature of the first version is built and tested, but nothing has been released yet. [Releasing](docs/release.md#the-first-release) lists what has to be set up before the first version goes live.

## Run it

You need Node 22.18 or later. [Corepack](https://github.com/nodejs/corepack) installs the right pnpm.

```sh
corepack enable
pnpm install
pnpm dev:fake   # the app with made-up data and an imitation of Google; needs no account
```

`pnpm dev:fake` opens a Chromium window. Install that browser once with `pnpm exec playwright install chromium`.

To use a real Google account, create a Google Cloud project with an OAuth web client and a Picker API key, and put the values in `app/.env.local`:

```sh
VITE_GOOGLE_CLIENT_ID=...
VITE_GOOGLE_API_KEY=...
VITE_GOOGLE_APP_ID=...   # the project number
```

Then run `pnpm dev`. [The architecture](docs/architecture.md#configuration) lists every setting.

## Build and check

| Command | Does |
|---|---|
| `pnpm build` | Builds the website and the app into `dist/` |
| `pnpm test` | Runs the unit tests |
| `pnpm verify` | Runs everything a pull request must pass |

## Find your way

- [Architecture](docs/architecture.md) and the [decisions](docs/decisions/README.md) behind it
- [Contributing](CONTRIBUTING.md)
- [Releasing](docs/release.md)
- [Security](SECURITY.md)

## Licence

The code is licensed under [AGPL-3.0-only](LICENSE). Docs and website text are CC BY 4.0.
