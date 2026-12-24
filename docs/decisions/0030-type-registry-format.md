# 0030. Type registry: one JSON file per category

Status: accepted, 2026-12-24. Verification: **confirmed by documentation**.

## Context

The registry drives forms, classification, suggestions, reminders, the summary and the score.

## Decision

- `registry/categories/<id>.json`, checked against `registry/schema.json` and by cross-reference tests, not at run time.
- Labels are English in the JSON. A translation would add `registry/locales/<locale>.json`; none ships.
- Readiness areas and rules live in `registry/readiness.json`, institutions in `registry/institutions.json`.
- A field a new type does not declare is kept and shown under Other details, so a type change loses nothing.

## Evidence

| Source | Shows |
|---|---|
| <https://json-schema.org/draft/2020-12> | schema dialect |

## Rejected

- One big JSON file: conflicts
- Runtime validation: the file ships with the app

## Consequences

- `ajv` is a development dependency only.
