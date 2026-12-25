# 0033. Hand-written service worker

Status: accepted, 2026-12-24. Verification: **confirmed by local experiment**.

## Context

The app needs a precached shell, a user-approved update and a share target.

## Decision

- About 100 lines at `/app/sw.js`, scope `/app/`: atomic integrity-checked precache, cached shell for every navigation, cache-first for hashed assets, and a POST share target that stores files and redirects to the Inbox. The files go to a small IndexedDB database of their own (ADR 0018).
- A new version waits until the person chooses Reload. Drafts are saved first.
- Cross-origin requests are never intercepted. The WebGPU model cache is exempt from clean-up.

## Evidence

| Source | Shows |
|---|---|
| <https://developer.mozilla.org/en-US/docs/Web/Progressive_web_apps/Manifest/Reference/share_target> | POST share handling |
| <https://webkit.org/tracking-prevention/> | Home Screen apps are exempt from the 7-day cap |

## Rejected

- Workbox, vite-plugin-pwa: a large tree for one precache and two routes
- Automatic `skipWaiting`: can swap code under an open form
- `file_handlers`: Chromium desktop only

## Consequences

- Safari has no share target; iPhone users import through Picker.
- Any website can post to the share address, so files are added only after the person has agreed.
- Device check: Android offers the installed app in its share menu, and shared files arrive.
