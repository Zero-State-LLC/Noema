# Storage qualification slices 06-10

Baseline: `310b640` (includes #991, fixing #986). Offline qualification only.
No production reads, policy changes, deploy, push or PR are part of this packet.

## Run the evidence

From `workers/noema` with the repository's normal Node dependencies:

```sh
npx vitest run test/storage-size-preservation.test.ts test/storage-replay-measurement.test.ts test/storage-post-ack-failure.test.ts test/storage-resume-identity.test.ts
node scripts/measure-replay-cache.mjs test/fixtures/storage-replay-cache.json
# Deliberate fixture/report refresh, then rerun without this variable:
UPDATE_STORAGE_ARTIFACT=1 npx vitest run test/storage-replay-measurement.test.ts
```

The checked-in JSON is a bounded synthetic six-agent fleet with real HTTP/DO
LOOK, INSPECT and MOVE results. It is not an exported live snapshot. Fixed Date,
fixed-width expansion keys and stable-sized local random identifiers make the
byte report reproducible. Tests regenerate fresh results and compare the report,
then independently execute the CLI on the saved fixture. The input ceiling is
2 MiB, expanded measurement ceiling 16 MiB, and entry ceiling 200. No sockets or
HTTP client are used by the measurement CLI. The settlement test intercepts every
fetch and only permits its in-memory `settlement.invalid` fake.

**Metric limitation:** JSON UTF-8 bytes are a deterministic pressure proxy, not
Cloudflare structured-clone/SQLite serialization size. The 128 KiB budget shown
in the report is an illustrative test threshold, not a claimed platform limit or
an approved storage budget. Production capacity is not established here.

## 06: Oversized-world preservation

`storage-size-preservation.test.ts` drives the real public Worker and DO handlers
with a fake value-isolated storage service whose failure is driven by bytes, not
by a one-shot error counter. Six entered admin-minted agents, an idle system actor,
non-default budgets, material lots, social memory, open trade reservations and
cached results survive the permitted message-tail compaction. The test checks
both attempted sizes against its measured cap, restarts the DO and checks exact
MOVE replay without a new sequence. Subsequent LOOKs prove occupancy survived
with the cap lifted, not that unbounded cache growth has been solved.

A replay-dominated case also seeds 56 bounded real result samples with a 20-message
tail, exceeds the illustrative 128 KiB cap by more than four times, refuses the
save without deleting any cached reply, and preserves holdings after restart.
This reproduces cache pressure independently of the large archived messages.

A 1 KiB stress cap rejects both original and compacted worlds, including message
counts 0, 20 and 25. Durable state remains exactly unchanged. Restart and a normal
save preserve holdings. An uncapped handler control accounts for LOOK's ordinary
attention cost. It deliberately uses a fresh request key: reusing a seeded ENTER
request key would replay ENTER and produce a false zero-cost oracle.

## 07: Replay-cache size budget measurement

Checked artifact: `workers/noema/test/fixtures/storage-replay-cache-report.json`.
The 16 visible sites and six agents are deliberately bounded, not a production
population claim. The archived oversized messages used in slice06 are removed
before sampling so replay-cache pressure is measured separately.

| Expanded entries | Whole world bytes | Incremental cache bytes | Cache share |
| ---: | ---: | ---: | ---: |
| 0 | 12,363 | 0 | 0% |
| 1 | 35,004 | 22,641 | 64.6812% |
| 28 | 521,184 | 508,821 | 97.6279% |
| 56 | 1,030,847 | 1,018,484 | 98.8007% |
| 200 | 3,623,807 | 3,611,444 | 99.6588% |

These are round-robin copies of the three sampled results, not 200 newly executed
commands. Each row includes key and JSON punctuation overhead. Individual sampled
results range from 7,865 to 23,453 bytes. All metric functions leave inputs intact.

## 08: BLOCKED ON EXPLICIT REPLAY COMPATIBILITY DECISION

**No bounded-storage strategy is implemented or approved by this packet.** #991
preserves exact cached results. Existing code still trims to 200 entries in
`NoemaWorldDO.applyCommand`; this qualification does not expand that authorization
into byte eviction, new expiry, read exemptions or observation reconstruction.

Concrete measured options at 200 fixture entries:

| Option, NOT selected | Measured bytes | Compatibility / implementation decision required |
| --- | ---: | --- |
| Keep exact results inline, current behavior | World 3,623,807 | Exact stored replies retained within existing count window. Byte pressure remains unsolved. |
| Remove `observation` from stored results | World 141,439 | Saves 3,482,368 bytes but changes exact replies. Decide whether original observation, current observation, absent observation or explicit resync is legal for retries, including reads. Even this exceeds the illustrative 131,072-byte threshold. |
| Store exact cache separately | World 12,363 plus cache object 3,611,446 | Preserves response content in principle, not atomicity. One cache value is still large. Individual results max 23,453. Decide per-entry/segmented layout, atomic world/cache commit, crash recovery, migration and deletion ownership before implementation. No split has been performed. |
| Byte-bound eviction or stop caching reads | Depends on owner-selected budget and window | Must decide replay lifetime, duplicate mutation handling, expired-key response, multi-player fairness and whether old observations are part of exact replay. No budget or eviction policy is inferred from these measurements. |

Required owner/spec decision: select a compatibility contract and approved byte
budget, identify canonical retry evidence after DO restart, and specify behavior
when even one exact result exceeds it. A follow-up implementation must demonstrate
same-key retries before/after compaction, restart, window expiry, ambiguous network
failure and concurrent canonical commit without repeating economics. This blocker
is limited to slice08 policy implementation. Slices06,07,09,10 remain runnable.

## 09: Post-canonical-ACK save failure, characterization not rollback policy

`storage-post-ack-failure.test.ts` calls the actual canonical settlement code against
an in-memory RPC, acknowledges the canonical revision, then arms the local world
write failure. Both TOOBIG (including its safe-tail retry) and an unrelated storage
exception are tested through public HTTP/DO admission.

Observed current behavior:

1. Canonical head advances and the MOVE energy/position effect is in its state.
2. `world_meta` persists revision 1 with healthy settlement status.
3. The local `world` value remains the pre-command snapshot.
4. The client receives HTTP 200 with `ok: false`, `COMMAND_FAILED`, despite the
   canonical effect. This follows the existing structured CommandResult envelope,
   not a new transport-status policy.
5. A cold LOOK reads the older DO snapshot. A subsequent new mutation uses the
   existing canonical pre-command fence to restore head state before applying.
6. The subsequent reverse MOVE commits revision 2 with contiguous event sequence,
   and material lots survive. No compensating event or economic refund is invented.

Contract evidence: `world-do.ts` `applyCommand` commits canonical settlement before
its final `save`; canonical rejection has pre-command restoration, but canonical
success followed by local save failure has no such rollback. `save` only safely
compacts the message tail. #991 expressly left this post-settlement boundary out of
scope. These tests record behavior, not an assertion that the client outcome or
cold-read freshness is desirable. The fake RPC validates revisions and sequence
but is not a substitute for a real Postgres integration transaction.

**Decision boundary:** define the client-visible outcome after known canonical ACK
but failed local publication, the read freshness/recovery gate, and durable retry
lookup. Decide whether to expose committed/degraded, retry/resync, or another
accepted protocol result. Do not roll back acknowledged economics locally or tell
a client its action was not committed. No recovery policy is selected here.

## 10: Accepted identity contract and remaining decision

Read authorities from local Noema-Specs checkout
`6d1545db86ab25bfa6c83b47b7f0e1ee72e0f9b1`:

- `rfcs/RFC-0120-agent-only-player-identity.md` (Accepted), especially Controller,
  Admission, legacy provenance, compatibility and no history rewrite.
- `docs/AUTH-AND-IDENTITY.md`: Player durability, `agent_id` wire mapping,
  Controller/provenance separation.
- `docs/AGENT-ONLY-PLAYER-IDENTITY.md`: executable agent-only admission contract.
- Runtime acceptance: `docs/RFC-0120-ACCEPTANCE.md`, accepted Specs pin `93b6963`.

`storage-resume-identity.test.ts` runs HTTP ENTER, WS AUTH, HELLO resume, actual DO
ACT, restart and HTTP LOOK for ordinary and admin-minted agent credentials. It
checks Player/Controller/session/jti, agent type, seal, normal scopes and same-ID
wire identity for matching-handle credentials. It proves no new Player and no
reset of energy or material lots. Human platform credentials and human/hybrid/
missing-type resume claims are denied without routing a command. Existing
`controller-ws-revocation-778.test.ts` covers revoke/rotate parity and is included
in focused validation.

**No actor-classification redesign is authorized here.** In current code,
`actorKindFromPrincipal` sees an admin-issued/no-enrollment credential as `system`;
resume drops `issued_by`, `amr`, `operator_id` and reconstructs `agent_id` from
`player_id`. Accepted identity authority does not specify a complete resume claim
payload or census/provenance derivation. When mint handle and explicit Player ID
differ, the synthesized wire `agent_id` string can differ too. This packet does
not bless those metadata differences as a durable identity contract.

Proposed owner/spec decision: require authentication and provenance claims needed
for census/operator ownership to be stable across resume, choose carry-signed-
claims versus resolve-current-Controller binding, and specify legacy resume-token
compatibility and scope attenuation. For explicit Player-ID/handle mismatch,
choose authoritative wire identity mapping before changing issuance/resume
representation. No new Player class, human inhabit path, historical rewrite or
silent scope expansion is acceptable. Exact persistence preservation remains
independent of any actor-kind label, per #991.

## Local validation and disposition

- Final full Worker suite: **3,056 passed, 23 skipped** (339 test files passed,
  two skipped). Twelve new storage tests are included.
- Focused related regressions before the additional replay-pressure case:
  **74 passed** across eight files. The final full suite includes that extra case.
- Official `npm run typecheck`: passed. Generated `worker-configuration.d.ts`
  churn restored, then tracked-type `tsc --noEmit` passed again.
- Full Python suite and REVIEW gate: **612 passed, 46 skipped**. Optional
  Postgres, official-client local E2E and default-path Specs artifacts account
  for the unavailable checks. No skip or test fixture was weakened.
- `check_agents_md.py`, agent-machine contract check, `git diff --check` and
  `trail check --base 310b640`: passed.
- Runtime storage, economics and identity source files are unchanged. Slice08
  strategy implementation remains blocked on the decision above. Slice09/10
  unresolved semantic choices are recorded, not silently implemented.
- Local commits only. Temporary dependency symlink and scratch Python environment
  are removed after validation. No root-worktree changes, push, PR or production
  action is part of this packet.
