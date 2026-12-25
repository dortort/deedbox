# 0022. Legacy access is a guided checklist and a printable kit

Status: accepted, 2026-12-24. Verification: **confirmed by documentation**.

## Context

Nobody can verify a death. Google's Inactive Account Manager releases chosen data to a contact after inactivity.

## Decision

- Record the designee, link to `myaccount.google.com/inactive`, let the owner confirm setup and the wait chosen, regenerate the Family summary into the vault root, and print a two-part kit.
- The kit describes a time-limited download, not access to the vault, and works without Deedbox.
- The yearly review is computed from `confirmedAt`: after 12 months a Home card and a notice on the Legacy screen appear. If the designee has a person record, an ordinary yearly reminder is added to it, so Calendar mails it too. Whoever can see the record sees the reminder, so its title does not say what it is about.
- Shared-drive vaults get different advice: add the person as a member now.

## Evidence

| Source | Shows |
|---|---|
| <https://support.google.com/accounts/answer/3036546> | up to 10 contacts, notified only after inactivity |
| <https://security.googleblog.com/2021/10/google-protects-your-accounts-even-when.html> | waits of 3 to 18 months; 3 months to download |

## Rejected

- Saying the designee gets access to the vault: untrue
- An importer for the downloaded archive: not needed, the folders are readable

## Consequences

- No API exists to check the setup.
- Live check: the layout of the released download and the current wait options.
