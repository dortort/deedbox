# 0011. Drive's Open with and New menus as a grant path

Status: accepted, 2026-12-24. Verification: **confirmed by documentation**. Covers spike 8.

## Context

Under `drive.file` a person has to give Deedbox access to each shared file. Google's integration guide does not say whether opening a file with an app does that.

## Decision

- Build it as the second grant path. Request `drive.install` at sign-in. Records use `application/vnd.deedbox.page+json` as the default type; PDF and images are secondary types.
- One parser reads `?state=` before the router starts, validates it, strips it with `history.replaceState`, then routes. Resource keys go in `X-Goog-Drive-Resource-Keys`. `userId` is not a `permissionId`, so it cannot tell whether the right person is signed in. The wrong account shows in files that cannot be opened, and `userId` is then the hint for signing in with another.
- `create` opens vault creation inside `folderId`.

## Evidence

| Source | Shows |
|---|---|
| <https://developers.google.com/workspace/drive/api/guides/handle-errors> | lists Open with as a remedy for `appNotAuthorizedToFile` |
| <https://developers.google.com/workspace/drive/api/guides/enable-sdk> | state format and console fields |
| <https://github.com/jgraph/drawio> | ships on `drive.file` and `drive.install` |

## Rejected

- Picker as the only path: depends on an embedded Google frame

## Consequences

- The Open URL cannot be localhost; tests simulate `?state=`.
- Live check: a multi-file open passes every ID; the New folder is writable.
