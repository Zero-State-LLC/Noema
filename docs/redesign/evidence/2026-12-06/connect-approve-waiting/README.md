# Connect's approve row: waiting, not broken — 2026-12-06

All six S8 reviewers over both rounds read Connect's disabled "Sign in to approve" as broken ([scorecard](../../../scorecard.md#defects-checked-round-2)). The button is disabled by design until a looked-up code is pending. It stays in the page, as `connect-enroll-honesty` and `play-email-login` require. The fix:

- **Before a looked-up code is pending,** Look up carries the primary style. A line under the buttons says "Look up the code first. Approve opens while its status is pending." Approve points to that line through `aria-describedby`.
- **Once a looked-up code is pending,** Approve takes the primary style and the line goes away.

Making Look up the primary step exposed an older race. Typing a code's eighth character starts a lookup, and clicking Look up before it returns starts a second one. Both then listed the code's details, so each row showed twice. Now only the latest lookup renders, and a stale one that fails no longer clears a newer result.

Local Worker (`wrangler dev`), headless Chrome. `/v1/auth/device/preview` was answered with a pending code. Raw results: [browser-check.json](browser-check.json).

| File | What it shows |
|---|---|
| `connect-390-waiting.webp`, `connect-1440-waiting.webp` | No code is pending: Look up is primary, Approve is quiet and disabled, and the line says when it opens. |
| `connect-390-pending.webp`, `connect-1440-pending.webp` | A pending code was looked up: "Sign in to approve" is primary and enabled, and each detail shows once. |

| Check | Result |
|---|---|
| Waiting, at 390 and 1440 px | Approve disabled and not primary; Look up primary; the line shown at 14 px |
| Pending, at 390 and 1440 px | Approve enabled and primary; Look up not primary; the line hidden |
| Sideways overflow | 0 |
| axe-core 4.14.0, colour contrast on | 0 violations at 390 and 1440 px |
| Console errors | None |
| Tests | Two new tests in `connect-approve-status.test.ts` failed first: the waiting state, and the double lookup (rows doubled). All 23 files that render Connect pass, 416 tests. |
