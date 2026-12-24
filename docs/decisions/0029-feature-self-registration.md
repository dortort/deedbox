# 0029. Features register through the file system

Status: accepted, 2026-12-24. Verification: **confirmed by local experiment**.

## Context

About six people add features at once in separate worktrees.

## Decision

- `app/src/features/<name>/feature.ts` default-exports `defineFeature({...})`: routes, nav, commands, jobs, panels, actions, activity describers and one optional `start` function. `import.meta.glob` collects them.
- Messages sit beside the feature as `messages.<locale>.ts`. Registry categories, site pages and e2e specs are discovered the same way.
- A feature never imports another feature. Shared code lives outside `features/`.
- `start` runs once per tab after boot and returns its own clean-up. It exists because several features need behaviour tied to a tab: the palette shortcut, recents, view history, update detection, window drops and idle locks.
- Platform-check probes (`*.probe.ts`) and AI adapters (`ai/providers/*.ts`) are found the same way.
- A small, typed set of panel and action slots replaces edits to shared screens.

## Evidence

| Source | Shows |
|---|---|
| <https://vite.dev/guide/features> | glob import |

## Rejected

- A central routes file: a merge conflict per feature
- A plug-in framework: one start function covers every case
- Invisible components in a panel slot as a stand-in for `start`

## Consequences

- Adding a feature touches only its own folder.
- Slots are added only when two features meet on one screen.
