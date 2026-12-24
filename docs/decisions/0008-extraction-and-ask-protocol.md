# 0008. Schema-constrained extraction and a shared Ask loop

Status: accepted, 2026-12-24. Verification: **needs live-account check**. Covers spike 5.

## Context

Models invent values, and document text can contain instructions.

## Decision

- Extraction is one call with one static schema: `typeId` (the record), `documentTypeId` (the document), `title`, `summary`, `keywords`, `fields[{key,value,page,quote}]`, `reminders[{title,date,page}]`. The prompt carries field definitions for the five best local candidates. If the model picks another type, repeat once. All values are text in a form that the prompt names per field kind, because one schema serves every field.
- The app drops unknown keys, checks each quote against its page, prefers validator-found values, and leaves everything in Inbox review.
- Ask loops over `generateStructured` with a step schema, at most eight steps, and four read-only tools: `search`, `get_page`, `read_file`, `list_gaps`.
- A citation is kept only if a tool returned its ID in that conversation. Checklists and filing are proposals the person confirms. The app builds all links and renders no remote images.

## Evidence

| Source | Shows |
|---|---|
| <https://platform.claude.com/docs/en/build-with-claude/structured-outputs/schema-rules> | arrays of key/value for unknown keys; nullable required properties |
| <https://platform.claude.com/docs/en/build-with-claude/citations> | native citations cannot be combined with structured outputs |

## Rejected

- A generated schema per type: compiled repeatedly, wrong when the guess is wrong
- Write tools for the model: prompt-injection risk

## Consequences

- One loop and one fake provider serve all tiers.
- Live check: extraction quality on real documents per tier.
