# 0006. Default document reading: pdf.js, Tesseract and a small static-embedding model

Status: accepted, 2026-12-24. Verification: **confirmed by local experiment**. Covers spike 5.

## Context

Everyone gets type and page suggestions with no setup, on one thread, from files shipped in the site.

## Decision

- `pdfjs-dist` 6.5.438 for text; `tesseract.js` 7.0.0 with `tesseract.js-core` pinned to 7.0.0 and the `4.0.0_best_int` English data for pages with fewer than 32 non-space characters.
- `minishlab/potion-base-8M`, quantised to int8 (7.7 MB), evaluated in about 30 lines of TypeScript with `@huggingface/tokenizers` 0.2.0.
- Order of authority: validators and registry anchors, then embedding similarity plus 0.1 x normalised BM25, then the person. If the top two are closer than 0.10, show three choices.
- A build script downloads the pinned revision, verifies SHA-256, quantises, and writes a hashed file. The binary is not committed.
- Validators for dates, IBAN, passport TD3 lines and VIN are our own code, about 100 lines.

## Evidence

| Source | Shows |
|---|---|
| <https://huggingface.co/minishlab/potion-base-8M> | MIT licence, pinned revision bf8b0566 |
| <https://github.com/naptha/tesseract.js/blob/master/docs/api.md> | `corePath` must be a directory |
| <https://docs.github.com/en/pages/getting-started-with-github-pages/github-pages-limits> | 1 GB site, 100 GB a month soft limit |

## Rejected

- all-MiniLM-L6-v2 with ONNX Runtime: 4.5 times the download for equal accuracy here
- scribe.js-ocr: 48.7 MB
- `ibantools`, `mrz`: far more than needed

## Consequences

- Benchmark on 34 hand-written snippets over 30 types: BM25 18 right, this model 29. Indicative only; suggestions are English-centred.
- Departure from the spec's wording: the small model is JavaScript, not WASM. OCR is WASM.
- Models load lazily on first Inbox use.
