# Material conformance #987: approved slices 11 to 15

## Scope and local commits

- Slice 11: merged `origin/main` at `310b640` into `fix/material-affordances-987` with merge commit `cb4fe3c`. No rebase or force push.
- Slice 12: `6f4af1e`, six authenticated REFINE HTTP cases.
- Slice 13: `dddda9d`, nine authenticated compute CONVERT HTTP cases.
- Slice 14: `c6a6447`, the 14 REFINE reconciliation cases now run for every `MATERIAL_ARCHETYPES` member: FERROUS_ORE, SILICA_CELL, SALVAGE_COMPOSITE. Legacy shortfall remains SALVAGE_COMPOSITE only.
- Slice 15: bounded `failedAction` self-holdings projection repair, with red/green HTTP evidence below.

## HTTP boundary evidence

`workers/noema/test/agent-http-do-materials.test.ts` uses the existing `agent-http-do-fixture` harness: signed agent token, Worker `/v1/command`, actual `NoemaWorldDO.fetch`, actual application handlers, fixture-backed platform storage. Initial Player entry is also authenticated HTTP. Material/item setup is isolated fixture seeding, not an admin or product command.

REFINE covers exact SOUND inputs, refusal to substitute REFINED, reconciliation trimming, legacy SOUND/REFINED, and equipped cargo rig. Compute CONVERT covers exact silica, mixed qualifying grades, no silica, trimmed silica, legacy salvage shortfall, equipped rig, energy refusal, compute cap refusal, and clamping at 64. Tests assert exact economic deltas, refusal budgets/lots/sequence unchanged, and same-envelope replay after fixture reconstruction without additional spend. Last-seen telemetry is not economic state and is allowed to update.

## Failed-action holdings investigation

Issue #987 reports that refusal observations omit holdings. `buildObservation` already projects the authenticated Player's `inventory`, `equipment`, `material_lots`, and `lot_lines`. `failedAction` reused current location, budgets, and affordances, but omitted those existing self-only fields despite reporting that nothing changes.

The new authenticated HTTP absent-target INSPECT test failed before the repair: **1 failed, 15 passed**, because `material_lots` was undefined instead of the unchanged two SOUND and two REFINED lots. The repair adds only those four existing self-projection fields. It does not reconcile or credit lots, change consumption/grade policy, spend resources, expose additional room/social fields, or alter error outcomes. The test also checks inventory/equipment/lot lines parity with LOOK, unchanged persisted lots/items/budgets/sequence, hidden-room sentinel exclusion, and reconstruction replay.

This repairs observations produced by `failedAction`. It does not introduce observations on every bare `fail` path, including material refusals that currently return no observation. That broader envelope decision is not inferred from this issue.

## Validation on the completed code

- Pre-fix holdings test: 1 failed, 15 passed, missing `material_lots`.
- Post-fix HTTP material and existing rejection-privacy suites: **24 passed**.
- Before slice 15, all-material matrix plus HTTP: **72 passed** (57 item/material cases and 15 HTTP cases). Slice 15 adds one further HTTP case.
- `npm test` in `workers/noema`: **336 files passed, 2 skipped; 3112 tests passed, 23 skipped**. Includes normal watch-stage build.
- `npm run typecheck`: type generation and TypeScript passed. Unrelated generated declaration drift was restored. Committed-declaration `npx tsc --noEmit` also passed.
- Actual `.agents/machine.py go REVIEW` from VERIFY, using `/home/myslef/projects/noema-audit/.audit-venv/bin` on PATH and this checkout's `src` on PYTHONPATH: checks passed, **612 Python tests passed, 46 skipped, 2 warnings**, machine entered REVIEW. Existing skips include missing pinned Specs artifacts and optional PostgreSQL availability. Skips remain skips, not successful integration evidence.
- No test assertions or optional skip conditions were disabled to obtain green.

## Publication boundary

All changes are local. No push, PR update, PR merge, resource preflight, deployment, migration, or production action was performed by this lane. Root owns fresh resource preflight, push, independent review, and any subsequent publication. Fixture reconstruction is not hosted eviction or hosted acceptance. No hosted acceptance is claimed.
