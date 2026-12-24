# 0031. PDF, ZIP, Markdown and vCard

Status: accepted, 2026-12-24. Verification: **confirmed by local experiment**.

## Context

The summary, letters, legacy kit, recovery sheet and scans need PDFs; export needs a large ZIP; letters are Markdown.

## Decision

- `pdfmake` 0.3.16 for every PDF, including QR codes. Lines the font cannot draw are rendered to canvas and embedded.
- `client-zip` 2.6.0, streamed to a save picker, else to an origin-private file, else to memory with a size warning.
- `marked` 18.4.4 lexer only; tokens become Preact nodes and PDF content, never HTML.
- vCard 2.1, 3.0 and 4.0 parser of our own, about 100 lines.

## Evidence

| Source | Shows |
|---|---|
| <https://github.com/Touffy/client-zip> | Zip64 when needed |
| <https://github.com/markedjs/marked> | does not sanitise output |

## Rejected

- `pdf-lib`: unmaintained since 2021 and has no layout
- `fflate`: no Zip64 statement
- `marked` with DOMPurify: an HTML sink
- `vcard4`: rejects vCard 3.0

## Consequences

- About 320 KB gzipped for `pdfmake`, loaded on first use.
- Text in image fallbacks is not selectable.
