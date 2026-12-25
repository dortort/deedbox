# 0032. Scan with the phone's camera and our own TypeScript

Status: accepted, 2026-12-24. Verification: **needs live-account check**.

## Context

A photo of a page has to become a straight scan, which takes edge detection and perspective correction. Libraries do this in WASM.

## Decision

- Capture through `<input type=file accept=image/* capture=environment>`, repeated per page.
- A worker downsizes, finds the largest quadrilateral, and corrects perspective. Draggable, keyboard-movable corners always appear.
- `pdfmake` assembles the pages. The result goes to the Inbox.

## Evidence

| Source | Shows |
|---|---|
| <https://raw.githubusercontent.com/mdn/browser-compat-data/main/html/elements/input.json> | `capture` support |

## Rejected

- OpenCV.js: 13.3 MB for one screen
- Live camera view: more code, lower resolution

## Consequences

- No WASM is needed: correcting 12 megapixels took 90 to 145 ms here.
- Device check: detection on real photos. Corner dragging is the guarantee.
