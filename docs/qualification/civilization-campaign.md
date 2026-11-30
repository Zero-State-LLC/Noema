# Civilization campaign: isolated source qualification

Status: local candidate qualification only, 2026-11-30. Implements the campaign lane of Specs481's `specify/persistent-civilization-integration.md`. No release, deployment, RFC acceptance, resident activation, or production-world action is implied.

Current wire contract, corrected after independent Specs P1 review: the accepted legacy observation schema is closed and is not unconditionally extended. Identity is requested only by `OBSERVE` with `arguments.observation_schema = "noema.hosted-observation/1"`. Default OBSERVE, LOOK and mutating responses remain legacy-shaped. Unsupported/nonstring schema selectors, or a selector attached to another command, must return `INVALID_REQUEST` before world apply. Earlier evidence below is chronological and is superseded by the explicit-negotiation receipt.

## Run

```sh
python3 scripts/qualify-civilization.py
# Alternate official SDK source checkout:
python3 scripts/qualify-civilization.py --client-path ../noema-civilization-client
# Full vertical helper qualification, only when explicitly selected:
python3 scripts/qualify-civilization.py --client-path ../noema-civilization-client \
  --orin-path ../noema-civilization-orin --specs-path ../noema-civilization-specs
# Native compiler without Wrangler-generated file changes:
cd workers/noema && node node_modules/typescript/bin/tsc --noEmit
```

The runner uses existing installed dependencies, never installs packages, removes inherited NOEMA/Supabase/Cloudflare configuration, and requires the official SDK source directory. It prints both git base revisions and deterministic source-tree SHA256 fingerprints because the candidates are deliberately uncommitted. An ordinary runtime-only Vitest invocation does not qualify the SDK: its cross-repository test requires `CIVILIZATION_CLIENT_PATH`, which this runner always sets after validating the checkout. A missing SDK is a runner error, not a successful campaign.

## Actual boundaries exercised

| New file | Actual assertions |
| --- | --- |
| `workers/noema/test/civilization-integration-identity.test.ts` | Minted agent bearer credential through Worker `/v1/command`, absent-membership OBSERVE refuses without creating a Player, deliberate entry, stored world/genesis and authenticated Player/Controller identity, request-argument substitution cannot replace identity, repeated quiet observations retain cycle/sequence and budgets, fixture object reconstruction retains identity. |
| `workers/noema/test/civilization-integration-campaign.test.ts` | Three independently authenticated isolated Players. Actual organization creation, membership, office creation and assignment. Non-holder treasury harvest refuses without advancing sequence. Holder harvest depletes resource stock, treasury SUPPLY transfers cargo, personal HARVEST produces typed salvage material, contract posting escrows treasury and refuses self-fulfillment, actual REPAIR emits ENTITY_UPDATE, consumes cargo and increases condition. Same-key replay after object reconstruction is identical with no second sequence advance. Actual contract fulfillment attributes the helper. Private MESSAGE and hidden room/entity sentinels stay out of anonymous WATCH. Repair plate remains visible after its repairer moves away and the object reconstructs, without falsely listing that actor as present. |
| `workers/noema/test/civilization-integration-sdk.test.ts` | New loopback-only Node HTTP bridge forwards unmodified command bodies and headers to the real Worker. Actual official Python `NoemaClient`, credential file API, discovery, HTTP transport, `connect(auto_enter=False)`, strict `observe_readonly`, and deliberate separate `ensure_in_world`. Exact command sequence distinguishes absent-member strict OBSERVE from deliberate entry and compatibility OBSERVE. Repeated strict observations leave snapshot coordinates unchanged. No response or reducer-success stubs. |

All commands route only to `test.hosted-canonical.transport-boundary`. This identifier is a local fixture, not a deployed world. Runtime fetch is fail-closed against external network. The SDK process permits socket connections only to `127.0.0.1`, with temporary credentials and configuration deleted on exit. Tokens travel through child stdin and are redacted from assertion diagnostics.

The only initial scenario adjustment is explicit starting budgets before organization creation. Organizations, offices, treasury balances, contracts, harvested holdings, repairs and subsequent outcomes are produced by the real application handlers. No later action result is seeded. No production source, existing tests, or canonical fixture is edited by this lane.

## Evidence ledger

Base git revisions observed by the runner:

- Runtime: `e02f49ef0700e9bb731f0e1cdc24d1ec424c9bbf` plus concurrent uncommitted runtime identity/WATCH changes.
- Official client: `2dbe95394631b2eefb9a84fc10549f249d9a2ee3` plus concurrent uncommitted strict observation changes.

Test-first baseline, before runtime identity implementation:

```text
2026-11-30 15:24Z
cd workers/noema && npx vitest run test/civilization-integration-identity.test.ts
1 test failed, assertion at :17
Actual authenticated OBSERVE lacked identity_schema, world_id, genesis_id,
controller_id, profile and protocol. Existing player_id was present.
Absent-membership OBSERVE already refused without entry.
```

Existing mechanics were not deliberately broken to manufacture a RED. The first mechanics campaign passed. Follow-up assertions initially incorrectly assumed treasury SUPPLY creates typed lots. Inspection and actual observation showed it updates the legacy cargo ledger, not typed provenance. The final campaign separately tests ledger supply and uses the existing personal HARVEST producer for typed material before repair. This does not claim typed treasury provenance.

Qualification run at 15:32Z:

```text
python3 scripts/qualify-civilization.py
7 files passed, 29 tests passed, no skips
runtime_source_sha256 953c4a04c9aac91cc53d326891fb4c9b060bbc52de20dec910e265219a21ff2a
client_source_sha256 343fe8d5393fdbb5f546899fe6a7c14c26a3542c7588686c311b60e849b6f89c
```

The command includes unchanged legacy `agent-http-do-materials` (16), `agent-http-do-org-identity` (1), `agent-http-do-mounted-social` (1), and `agent-http-do-repair-trace` (8), alongside the three new scenarios. The compiler initially found the new subprocess environment incompatible with generated production-literal ProcessEnv types and an independent WATCH test Node/global URL mismatch. Campaign environment typing was repaired without inheriting production configuration.

Final campaign run at 15:34Z, after strengthened historical trace and network-denial assertions:

```text
python3 scripts/qualify-civilization.py
7 files passed, 29 tests passed, no skips
runtime_source_sha256 fca01e744c285a2946057f1ac50150763d5751b8d8e2e81d0d840de0c69ceb35
client_source_sha256 9ad6df1e329259120116ad0e8e61b2ae7192f7e8200abcde08e83d0893cda2d8

cd workers/noema && node node_modules/typescript/bin/tsc --noEmit
exit 2: only test/watch-follow-civilization.test.ts:9 Node/global URL mismatch remains
No campaign file compiler errors remain. WATCH owner notified, file not edited here.

python3 -m py_compile scripts/qualify-civilization.py
exit 0
python3 scripts/qualify-civilization.py --client-path /nonexistent
exit 2, expected fail-closed missing SDK source
```

The fingerprints bind the source snapshots loaded for this run, not later concurrent edits. The WATCH compiler blocker above was present at 15:35Z. It was fixed in its owning lane and the later 15:42Z native compiler rerun below passed.

## Optional actual Orin helper through the same HTTP bridge

`--orin-path` is an explicit opt-in. The runner validates `src/noema_orin/official_client.py`, sets the integration selector itself, adds that source checkout to the Python import path, and requires the real integration result. A missing helper or failed import fails the test, not a skipped qualification. Without the flag, inherited `CIVILIZATION_ORIN_PATH` is removed and the original SDK/runtime checks remain independent of Orin. No sibling credentials, user configuration, default server, persona, inference model or store is loaded.

The extension calls actual `read_authenticated_observation(client, scope)` with the existing actual `NoemaClient` against the same loopback server. The `PersistenceScope` contains the authenticated fixture world/genesis/Player/Controller and literal `hosted` / `agent-protocol/v1`. The returned SDK `prepare_context` dictionary must preserve the full canonical namespace and exact quiet cycle/sequence. Those helper calls add exactly three world commands, all `OBSERVE`: valid scope, wrong expected genesis, and unavailable observed genesis. No helper ENTER_WORLD, CLI activation or action retry occurs.

For the missing-evidence negative case only, a test-only loopback control URL reconstructs the actual DO over the previously produced world state with `genesis_id` removed from its local metadata. This is an explicit metadata fault fixture, not a world command, production feature, altered successful reducer result or mocked observation. The bridge verifies the actual Worker response is `ok: true` but omits identity schema and genesis. The actual SDK/Orin chain must reject it with `OBSERVATION_IDENTITY_REQUIRED` despite a complete expected scope. Wrong expected genesis must reject with `OBSERVATION_IDENTITY_MISMATCH`. Both failures retain the previously validated SDK observation.

An audit hook refuses SQLite store opens during helper calls, temporary SDK credential/config file bytes must remain unchanged, bytecode writes are disabled, and CLI/memory/inference modules must remain unloaded. This is a narrow read-only helper qualification, not proof of all potential Orin storage or activation paths.

Test-first evidence on 2026-11-30 at 15:40Z: running the actual SDK HTTP test with explicit client and Orin selectors failed at the newly required `report.orin` assertion because the helper integration had not yet been wired. The existing real SDK transport assertions passed. This was a missing-campaign-integration RED, not a defect claim against the already-green helper unit suite.

`--specs-path` optionally validates an explicit Specs checkout and reports its git head, JSON schema source digest, and observation schema IDs. The hosted identity schema is labeled proposed candidate, the generic schema's acceptance is not inferred. Runtime/SDK/Orin source hashes, Specs hashes and schema IDs are compatibility evidence only, never proof of a released client, accepted RFC or deployed Worker version.

Final vertical verification at 15:42Z:

```text
python3 scripts/qualify-civilization.py --client-path ../noema-civilization-client --orin-path ../noema-civilization-orin --specs-path ../noema-civilization-specs
7 files passed, 29 tests passed, no skips
python3 scripts/qualify-civilization.py --client-path ../noema-civilization-client
7 files passed, 29 tests passed, no skips, no Orin integration claimed
cd workers/noema && node node_modules/typescript/bin/tsc --noEmit
exit 0
python3 -m py_compile scripts/qualify-civilization.py
exit 0
python3 scripts/qualify-civilization.py --orin-path /nonexistent
exit 2, expected explicit-checkout validation failure
python3 scripts/qualify-civilization.py --specs-path /nonexistent
exit 2, expected explicit-checkout validation failure
```

Exact source compatibility evidence emitted for that vertical run:

| Component | Git base | Source SHA256 |
| --- | --- | --- |
| Runtime TypeScript | `e02f49ef0700e9bb731f0e1cdc24d1ec424c9bbf` | `5900503fd4cf78ce7b540a1219f60350f20738f0bfdd42d0d06565b34f73dfbd` |
| Official SDK Python | `2dbe95394631b2eefb9a84fc10549f249d9a2ee3` | `9ad6df1e329259120116ad0e8e61b2ae7192f7e8200abcde08e83d0893cda2d8` |
| Orin Python | `1c107edcd3e86586644891ffb56305563e77ac7e` | `ade92f4d5505e88dd1c687fd23904548a3a9b61d8c76c68d3dd48cd56a85b5e3` |
| Specs JSON schemas | `7305a44e1300c0d48231f167664754988a6f5def` | `70eecd75f5f9e04806f59010bf51f22fc19d065fe0e070cb1c1538282c647b71` |

The runner also emitted the existing `observation.schema.json` ID and proposed `observation-identity.v1.schema.json` ID with explicit authority labels. These are source snapshots, not release/deployment attestations. All previously documented fake-storage and absent SQL durability limitations remain.

## Explicit hosted observation negotiation correction

At 15:51Z the campaign added a default-OBSERVE no-identity assertion before adapting its positive reads. Exact baseline:

```text
cd workers/noema && node node_modules/vitest/vitest.mjs run test/civilization-integration-identity.test.ts
1 test failed at :16
Expected legacy default OBSERVE not to have identity_schema.
Actual unconditional response contained noema.observation-identity/1.
```

Positive identity reads now use a dedicated explicit opt-in helper. Legacy ENTER_WORLD, LOOK and default OBSERVE are separately asserted not to gain identity fields. Unsupported string, null/numeric selector values and valid selectors placed on LOOK/MOVE must reject without advancing sequence, moving the Player or debiting budgets. The existing mechanics campaign stays on legacy commands and preserves all original actual-state assertions.

The actual SDK/Orin HTTP bridge also records every command's schema argument. It requires strict `observe_readonly` and all three actual Orin helper reads to opt in, while intentional ENTER_WORLD and its compatibility OBSERVE omit the selector and receive no identity extension. There is still only one HTTP bridge, and no mock identity success or production edits are introduced.

Final negotiated vertical verification on 2026-11-30 at 15:57Z, after the root-owned source change:

```text
python3 scripts/qualify-civilization.py --client-path ../noema-civilization-client --orin-path ../noema-civilization-orin --specs-path ../noema-civilization-specs
7 files passed, 29 tests passed, no skips, exit 0
python3 scripts/qualify-civilization.py --client-path ../noema-civilization-client
7 files passed, 29 tests passed, no skips, exit 0 (15:58Z, optional Orin not selected)
python3 -m py_compile scripts/qualify-civilization.py && git diff --check
exit 0
cd workers/noema && node node_modules/typescript/bin/tsc --noEmit
exit 0
```

This supersedes the earlier unconditional-publication qualification. Both legacy response absence and explicitly selected authenticated identity now pass, including actual SDK/Orin transport and every unchanged mechanics assertion. Source fingerprints from this run are compatibility evidence only:

| Component | Git base | Source SHA256 |
| --- | --- | --- |
| Runtime TypeScript | `e02f49ef0700e9bb731f0e1cdc24d1ec424c9bbf` | `95ed4ac9a8571d8e747e9beaeee9694ebc2626ccd228760efb813df57bec268b` |
| Official SDK Python | `dcb9f0a7ef811db92562cc81e1ccaddbb661cb3b` | `81e3fe7e878a61d9d201e3268a805fda06f25a6593852c27c6170b63ea2a7b33` |
| Orin Python | `1c107edcd3e86586644891ffb56305563e77ac7e` | `ade92f4d5505e88dd1c687fd23904548a3a9b61d8c76c68d3dd48cd56a85b5e3` |
| Specs JSON schemas | `7305a44e1300c0d48231f167664754988a6f5def` | `fff57effcc3028fc034568d921de51618052a0a9497d484a94971e48254799ba` |

The runner reports requested schema `noema.hosted-observation/1` and identity schema `noema.observation-identity/1`. Both hosted and identity schema IDs are labeled proposed candidates. The legacy observation schema is labeled existing with acceptance not inferred.

## Actual runtime full-schema acceptance

The optional `--specs-path` now requires validation of the actual successful, explicitly negotiated OBSERVE response captured directly from the existing HTTP bridge before SDK conversion. It does not substitute a Specs fixture, rebuild the observation from SDK fields, add another transport, or issue another world command. The original exact command/schema sequence and all mechanics assertions remain in force.

Validation uses the explicitly selected checkout's complete `specs/hosted-observation.v1.schema.json`, `jsonschema.Draft202012Validator`, and a `referencing.Registry` populated only from local schema resources. Schema meta-validation runs first. Unknown reference retrieval and all validator socket connections are refused. One copy of the actual response must pass. Two cloned mutation controls must fail: removing `identity_schema`, and replacing gameplay `available_actions` with a scalar. Thus checking only the identity envelope cannot satisfy this campaign.

No package is installed or added as a product dependency. The runner defaults to its current Python interpreter and requires existing `jsonschema` and `referencing` when Specs is explicitly supplied. `--validation-python /path/to/existing/python` selects another installed interpreter without resolving away virtualenv identity. The explicit interpreter flag requires `--specs-path`. Missing capability fails with exit 2 before running tests. The runner clears ambient Specs/validator selectors, so omitted `--specs-path` reports `schema_validation: NOT_RUN`, never PASS, while preserving the normal SDK-only campaign.

Test-first receipt at 16:03Z on 2026-11-30:

```text
cd workers/noema && CIVILIZATION_CLIENT_PATH=../../../noema-civilization-client CIVILIZATION_SPECS_PATH=../../../noema-civilization-specs node node_modules/vitest/vitest.mjs run test/civilization-integration-sdk.test.ts
1 failed, missing report.schema_validation at :172, expected PASS and both rejection controls
```

This RED records missing campaign validation, not a schema/runtime defect. After wiring validation, the actual raw runtime observation passed the frozen complete candidate schema without changing the builder or widening the schema:

```text
python3 scripts/qualify-civilization.py --client-path ../noema-civilization-client --orin-path ../noema-civilization-orin --specs-path ../noema-civilization-specs
7 files passed, 29 tests passed, no skips, exit 0 at 16:04Z
final runner receipt: {"schema_validation": "PASS", "candidate_only": true}
CIVILIZATION_SPECS_PATH=/nonexistent CIVILIZATION_VALIDATION_PYTHON=/nonexistent python3 scripts/qualify-civilization.py --client-path ../noema-civilization-client
7 files passed, 29 tests passed, exit 0, schema_validation NOT_RUN
python3 scripts/qualify-civilization.py --client-path ../noema-civilization-client --specs-path ../noema-civilization-specs --validation-python /usr/bin/false
exit 2, expected unavailable-validator refusal
python3 scripts/qualify-civilization.py --validation-python /usr/bin/python3
exit 2, expected explicit Specs selection required
```

The full vertical also passed with an explicitly supplied existing virtualenv interpreter via `--validation-python` at 16:05Z: 7 files, 29 tests, schema validation PASS. No machine-specific interpreter path is embedded in runner or test code. Python compilation and `git diff --check` passed. The concurrent native TypeScript check found only a separately root-owned issue in `watch-projection-singleflight.test.ts:147` (`movedResponse` unknown), reported to the coordinator without editing that test.

Source compatibility evidence: runtime base `732d3b089fe164393bb59a9bb9cbe5c469f93b79`, SDK base `dcefad847c9c87eef763b2df94cfe100ed226e7b`, Orin base `0a10186e4fabb1d474ed0bcb724bb0c0aa04295e`. Their source digests and the full Specs digest remain exactly those in the negotiated receipt above. The candidate is Draft, not Accepted. Passing complete shape validation does not establish authenticity on its own, release/deployment provenance, SQL durability, or hosted acceptance.

## Scope limitations and unqualified cases

- This is real application routing, authentication, DO handlers and reducers over the existing in-memory Cloudflare platform fixture. It is not hosted workerd scheduling or Cloudflare storage durability evidence.
- The shared fixture has no Supabase binding. No external SQL canonical commit/RPC, canonical durable-head recovery, fencing contention, ambiguous SQL settlement, or post-ACK SQL/DO crash consistency is qualified here. No mocked canonical ACK is substituted and called end-to-end. Existing canonical settlement code is untouched.
- Object reconstruction retains the fixture's Map-backed storage. It is not hosted eviction, process death, or a database restart.
- Office authority and assignment are exercised. Full succession activation, long-time decay, law changes, civic expiry and new mechanics are not inferred from these cases.
- Treasury SUPPLY's cargo transfer does not establish typed-lot provenance. Personal HARVEST's typed output and actual repair consumption are separately observed.
- Real HTTP is exercised with the official candidate SDK and, when explicitly selected, the actual Orin read-only helper including wrong expected genesis and actual unavailable-genesis response. WebSocket transport, revoked/expired credential campaigns and broader malformed-identity matrices remain owned by the runtime/SDK contract suites, not claimed from this campaign.
- Recovery PRs #989, #999, #1000 and #1004 remain independent. This work does not merge them or claim their integration.
- WATCH checks are wire-privacy checks only. Browser, WebGL, desktop/mobile and assistive-technology qualification remain separate.
- No real Player, Perihelion credential, network world endpoint, payment, production resource, migration or deploy is accessed.
