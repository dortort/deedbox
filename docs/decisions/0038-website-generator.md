# 0038. A small site build of our own

Status: accepted, 2026-12-24. Verification: **confirmed by local experiment**.

## Context

About fifteen Markdown pages with build-time search, under a policy that allows only this origin.

## Decision

- `site/build.ts`: `marked`, one layout function, navigation derived from page front matter, a MiniSearch index, Vite for CSS and scripts.
- Pages live in `site/content/**/*.md`; interactive pages in `site/interactive/<slug>/`; pages computed at build time in `site/generated/*.ts`.
- The privacy page is assembled from one fragment per topic, each with its own dated changes, so each milestone adds the data flows it creates. The build check compares the page with the policy hosts and scopes.
- A test over the built site checks the policy, inline code, third-party scripts, internal links and accessibility.

## Evidence

| Source | Shows |
|---|---|
| <https://pagefind.app/docs/hosting/> | needs WebAssembly in the policy |

## Rejected

- Astro, Eleventy, VitePress: 18 to 52 dependencies
- Pagefind: weaker policy and a larger payload

## Consequences

- Site pages carry a stricter policy than the app: no Google, AI, worker or WASM sources.
