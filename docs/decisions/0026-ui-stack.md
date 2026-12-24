# 0026. Preact, signals, CSS Modules and native elements

Status: accepted, 2026-12-24. Verification: **confirmed by local experiment**.

## Context

The interface is registry-driven forms and lists under a strict CSP.

## Decision

- `preact` 11.3.0 and `@preact/signals` 2.12.0, plain TSX compiled by Vite.
- CSS Modules plus one `tokens.css`, `light-dark()` with a `data-theme` override, system fonts. Native `dialog`, popover, `details` and inputs; hand-written combobox, tabs, toast and sortable list.
- Style props are objects. `innerHTML` and `dangerouslySetInnerHTML` are banned by lint.
- A 40-line hash router and a typed `t()` over `Intl`.

## Evidence

| Source | Shows |
|---|---|
| <https://preactjs.com/guide/v11/upgrade-guide> | current major |
| <https://developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Headers/Content-Security-Policy/style-src> | style properties set from script are allowed |

## Rejected

- React: 68 KB against 8.6 KB gzipped for the same sample
- Svelte, Solid: compiler or version risk
- Lit: shadow DOM complicates labels and tokens
- Tailwind, UI kits, i18next, date-fns: more than needed

## Consequences

- Full reload instead of component hot reload in development.
