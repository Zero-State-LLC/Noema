# Authenticated observation identity qualification

Date: 2026-11-30. Status: source-only candidate for Draft RFC-0145. Not accepted, released or deployed. No production calls, credentials, installation, migration or canonical live-world actions were used.

## Owned source and API

- `workers/noema/src/types.ts`: additive optional hosted identity fields on the existing `Observation`, preserving legacy observations and existing required `player_id`, `cycle` and `sequence`.
- `workers/noema/src/observation-identity.ts`: `publishObservationIdentity(result, principal, world, meta): CommandResult`. Takes the already authenticated `PlayerPrincipal`, loaded runtime world identifier and loaded canonical genesis metadata. It does not authenticate arbitrary dictionaries and must only be called from the admitted command boundary.
- `workers/noema/src/world-do.ts`: explicit versioned OBSERVE negotiation and response publication after the existing `applyCommand` in `handleFetch`. Only `arguments.observation_schema: noema.hosted-observation/1` on OBSERVE selects this proposed hosted contract. The common authenticated `/command` path is used by HTTP and the accepted WebSocket protocol. Default observations and all unselected/mutating responses retain their original wire shape. No changes inside reducers, recovery paths or public WATCH projection.

The extension publishes exactly `identity_schema: noema.observation-identity/1`, canonical `world_id`, canonical `genesis_id`, principal `player_id` and `controller_id`, `profile: hosted`, and `protocol: agent-protocol/v1`. Identifiers must be 1..256 Unicode code points without surrounding whitespace or C0/C1 controls. Coordinates must be nonnegative integers, never booleans. Missing/malformed source identity, unsupported principal protocol/controller type, conflicting snapshot identity or incompatible retained markers suppress the complete extension. Existing legacy `player_id` remains a legacy field even when the extension is suppressed.

`revision` is always omitted. The publication seam cannot attribute current meta revision to cached/replayed observation snapshots. Cycle and sequence remain the returned snapshot's coordinates, not current-head claims. No requested world, request arguments, readiness data, display name or configuration default supplies missing identity.

The helper copies the result and observation and never changes the original reducer result or idempotency cache. It has no storage, network or mutation dependencies. Rejections without observations remain unchanged.

## Assertion RED and GREEN

1. At 07:24 PST, before implementation, `vitest run test/observation-identity-runtime.test.ts` produced one actual assertion failure at the mounted HTTP response: six new fields were absent while the existing `player_id` was present. This was not an import or infrastructure failure.
2. After the extension landed, the identity assertion passed. An additional new test assertion incorrectly expected the entire retained world to remain identical after OBSERVE. Inspection showed pre-existing liveness timestamps, Player normalization and idempotency-cache writes. That overbroad assertion was corrected to check stable cycle/sequence/room and absence of persisted publication identity. Existing tests, fixtures and runtime behavior were not changed.
3. At 07:28 PST, three added assertions for incompatible cached schema/profile/protocol markers failed, with the helper incorrectly restamping v1. The implementation now suppresses the extension for those cases.
4. Final targeted command and current results are recorded below. No claim is made that the existing OBSERVE implementation is a zero-write storage operation. Instead, a paired real-DO test compares legacy versus identity-enabled OBSERVE storage-write counts and proves this publication adds no writes. Frozen helper inputs and retained cache checks additionally prove no in-memory publication mutation.

## Test coverage

`workers/noema/test/observation-identity-runtime.test.ts` uses the existing actual mounted Worker HTTP -> JWT/seal admission -> World DO harness. Its test-local metadata variant supplies only platform storage/namespace fakes, never mocked successful application results. It covers:

- authenticated controller and Player binding despite spoofed request arguments;
- real canonical metadata, missing/malformed genesis, stored successor identity versus configured default;
- retained restart and idempotent replay with exact old snapshot coordinates and no revision;
- cached Player/controller/world/genesis substitution and malformed coordinates through actual DO command publication;
- no publication identity persisted in reducer caches, stable cycle/sequence/location, and equal storage-write counts with/without identity;
- unauthenticated command denial before dispatch, plus HTTP 200 public `/watch`, `/v1/watch/live` and `/v1/watch/map` privacy checks;
- real `handleProtocolFrame` AUTH and OBSERVE admission routed through the real DO handler, both with and without canonical genesis. The route callback substitutes namespace transport only.

`workers/noema/test/observation-identity-validation.test.ts` covers immutable input/result handling, identifier bounds/control characters, missing sources, boolean/fractional/negative/nonfinite coordinates, conflicting snapshot identity, unsupported cached markers and rejection compatibility.

These are local application-handler/fixture checks, not live socket/workerd, SQL settlement, production authorization audit or RFC acceptance evidence. The WebSocket tests execute the actual protocol frame handler and actual DO, not a network socket handshake. Legacy WebSocket revocation/resume, HTTP admission, world binding and settlement resync suites remain in the targeted cohort unchanged.

## Reproduction

Dependencies were reused through an untracked local symlink to `../noema-world-storage/workers/noema/node_modules`. No package/lockfile changes or network installation.

```sh
cd workers/noema
./node_modules/.bin/vitest run \
  test/observation-identity-runtime.test.ts \
  test/observation-identity-validation.test.ts \
  test/observation-identity-next10.test.ts \
  test/agent-http-do-*.test.ts \
  test/protocol-ws.test.ts test/controller-ws-revocation-778.test.ts \
  test/agent-hosted-ingress-isolation.test.ts test/agent-inhabit.test.ts \
  test/agent-play-scope.test.ts test/storage-resume-identity.test.ts
./node_modules/.bin/tsc --noEmit
```

Final targeted receipt, started 07:31:38 PST on 2026-11-30: **18 files, 162 tests passed**, including **46 new tests** (20 actual runtime/transport and 26 helper validation), exit 0. Receipt: session scratch `observation-identity-targeted.log`. `git diff --check` also passed. Native typecheck initially passed source, then found a missing required `available_actions` in the new minimal helper test fixture, which was corrected. A subsequent combined-worktree typecheck found concurrent SDK-campaign ChildProcess overload errors and a WATCH test Node URL overload error. Final refreshed `tsc --noEmit` at 07:33 PST exited 2 solely on other-owned concurrent tests: `civilization-integration-sdk.test.ts:60` environment literal assignments and `watch-follow-civilization.test.ts:9` Node URL overload. No runtime-lane diagnostics remain. These were reported to the coordinator without editing disjoint files. The integration owner must refresh combined native typecheck after those repairs.

## Compatible negotiation repair, 15:55Z

Independent Specs review P1 `4741427079` correctly identified that a dedicated identity-fragment schema does not override the closed generic Agent Protocol v1 observation schema. The initial unconditional publication was not wire-compatible. It was not deployed or released.

The candidate now requires explicit OBSERVE argument `observation_schema: noema.hosted-observation/1`. A supplied unsupported, nonstring or non-OBSERVE selector returns existing `INVALID_REQUEST` before applying the command. Missing canonical identity still yields an unextended legacy observation, which strict callers must reject. The generic schema is unchanged, and the owning Draft RFC specifies a separately selected full hosted wire contract rather than claiming the old schema permits additional fields.

Before root implementation, 18 new actual-DO negotiation tests produced 17 assertion failures. After repair, all 18 passed. Together with 20 actual identity runtime tests, 26 immutable-helper tests and the two unchanged historical storage measurement tests, the focused cohort passed **66 tests across four files**. Full native TypeScript check passed. In particular, the checked-in measurement fixture and report remain unchanged and reproduce exactly, instead of overwriting historical byte evidence to accept a compatibility regression. Full candidate acceptance and source identities are recorded in the integration packet.

## Boundaries

No commits, push, shared-machine transitions, production fetches, credentials, release or deployment occurred in this lane. Existing recovery paths and fixtures are untouched. Shared concurrent WATCH/campaign changes are not owned or qualified by this document. Source qualification does not promote the Draft RFC or any live rollout gate.
