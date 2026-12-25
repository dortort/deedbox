# 0008. Schema-constrained extraction and a shared Ask loop

Status: accepted, 2026-12-24. Verification: **needs live-account check**. Covers spike 5.

## Context

Models invent values, and document text can contain instructions.

## Decision

- Extraction is one call with one static schema: `typeId` (the record), `documentTypeId` (the document), `title`, `summary`, `keywords`, `fields[{key,value,page,quote}]`, `reminders[{title,date,page}]`. The prompt carries field definitions for the five best local candidates. If the model picks another type, repeat once. All values are text in a form that the prompt names per field kind, because one schema serves every field.
- The app drops unknown keys, checks each quote against its page, prefers validator-found values, and leaves everything in Inbox review.
- Ask loops over `generateStructured` with a step schema, at most eight steps, and four read-only tools: `search`, `get_page`, `read_file`, `list_gaps`.
- A citation is kept only if a tool returned its ID in that conversation. Checklists and filing are proposals the person confirms. The app builds all links and renders no remote images.

### Bills and service accounts

- The Service and the Account number of a bill are ordinary extracted fields, declared in the registry under `account` of the company type. So the rules for sensitive values, locked fields and AI services hold for them without exceptions. The rules on the device read them from labels and a list of words.
- The account number decides which account a bill belongs to, then the service. Where neither is certain, a person chooses. The review proposes, and the person can change or decline it. A number that an account has is never replaced.
- A file that is in the folder of an account stays with that account when it is read again. One that a person has put elsewhere on the record is not moved into an account unless they ask for it.
- A utility bill can belong to a home or to the company that sent it. If the household has records of both, a person chooses, until an account number settles it.
- The ID of a new account comes from the extraction document. It is not derived from the account number, because a short number could be guessed from its hash when fields are locked. So two devices can make two accounts for one number at once, and a job joins them afterwards. Only accounts that came from a bill and that nobody has edited or wanted apart are joined.
- A folder or bill that somebody has not picked looks the same to them as one that is gone. So a device joins or removes an account only when it sees every document that others have added to the record, and gives it no new folder unasked. Such a bill goes on the record itself.

## Evidence

| Source | Shows |
|---|---|
| <https://platform.claude.com/docs/en/build-with-claude/structured-outputs/schema-rules> | arrays of key/value for unknown keys; nullable required properties |
| <https://platform.claude.com/docs/en/build-with-claude/citations> | native citations cannot be combined with structured outputs |

## Rejected

- A generated schema per type: compiled repeatedly, wrong when the guess is wrong
- Making accounts without a review, or one per bill to be merged by hand
- Write tools for the model: prompt-injection risk

## Consequences

- One loop and one fake provider serve all tiers.
- Live check: extraction quality on real documents per tier.
