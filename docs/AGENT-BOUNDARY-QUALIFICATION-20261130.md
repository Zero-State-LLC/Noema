# Agent command boundary qualification, November 30, 2026

## Scope and source identity

Approved forty-slice execution, slices 16–20. Source baseline: `310b640` (merged Player-preserving TOOBIG repair). This is an evidence-only refresh of existing implementations, not a new parser, human PLAY feature, alias policy, or hosted acceptance run. Issues #778 and #782 remain broader trackers and are not closed by this checkpoint.

| Execution input | SHA-256 |
|---|---|
| `workers/noema/src/actions.ts` | `bfcfea78cb9c8e9a29c13b917c6438572b96be2e5ca548aa327247db173988e6` |
| `workers/noema/src/world-actions.ts` | `516b25b096288fd8dc57ca829d7f28f5023acfee034f2102bf0e81ad53a8c26d` |
| `workers/noema/src/command-aliases.ts` | `f34f31f2e35ba4b8fa5bfb1300155c84d5a320c2093b225652e0f84ca4476e1f` |

The historical [developer text command inventory](DEVELOPER-TEXT-COMMAND-INVENTORY.md) already records aliases, errors, parser/admission layering and its source pins. Its November 12 bounded crosswalk remains historical. This checkpoint does not silently repin its exhaustive source table or claim every grammar branch was executed.

## Slice outcomes

| Slice | Existing contract exercised | Executed witness | Limit |
|---|---|---|---|
| 16, alias/error inventory | Text parsing retains transient exact `sourceInput`; structured normalization does not fabricate it. Parser errors remain distinct from alias/macro admission errors. Alias bounds are 16 entries, depth 4 and 5 macro steps. | `mud-command-parser`, `t08-parser-boundary`, `command-aliases` | Finite inventory reconciliation and named witnesses, not exhaustive new execution of every historical grammar row. |
| 17, MOVE equivalence | `e`, `east`, `go east`, `walk east`, `move east` produce the same projected canonical effects as structured MOVE east. Hidden north variants refuse without mutation. | `r4-phrase-effect-equivalence` | Real reducer and settlement callback effects, not a PostgreSQL acknowledgement or hosted receipt. |
| 18, context targets | Five INSPECT phrases resolve the same visible entity as structured INSPECT. MESSAGE spellings preserve recipient identity and delivery; absent/distant/collision cases preserve refusal/privacy boundaries. | `r4-phrase-effect-equivalence`, `recipient-privacy-next10` | Bounded targets and recipient cases, not every target-bearing verb. |
| 19, ambiguity invalidation | Same-ID label changes, session changes, leave/re-enter and intervening HELP/WAIT/unknown input invalidate picks. Recipient departure/recycled labels never replay discarded private bodies. Sealed targets and office/policy changes recheck applicable authority. | `mud-command-parser`, `clarification-materiality-next`, `clarification-authority-policy` | Existing bounded positive and negative controls, not all combinations of mutable fields or hosted token revocation. |
| 20, alias/macro admission | Hosted/default structured dispatch does not parse Player text, including contradicting `arguments.line`. Developer positive controls prove the parser spy is live. Mounted authenticated HTTP refuses text aliases/macros, preserves retained colliding JOIN aliases without expansion, and rejects legacy human/hybrid Player claims. | `t08-parser-boundary`, `admission-mode-default`, `agent-http-do-boundary`, `s4-macro-stop-and-equivalence` | Actual application handlers with synthetic platform/storage, not workerd WebSocket delivery, hosted revocation or independent code-owner approval. |

Existing developer macro tests additionally cover player-scoped aliases, cycle/depth protection, ambiguity stops, world unavailability, fresh-room target resolution, presence-pressure refusal and projected per-step effects. RFC-0120 agents-only identity remains unchanged. Human aliases and macros are not restored as production requirements.

## Reproduction

From `workers/noema`, run:

```sh
npm run build:watch-stage
./node_modules/.bin/vitest run \
  test/mud-command-parser.test.ts \
  test/r4-phrase-effect-equivalence.test.ts \
  test/clarification-materiality-next.test.ts \
  test/clarification-authority-policy.test.ts \
  test/t08-parser-boundary.test.ts \
  test/admission-mode-default.test.ts \
  test/command-aliases.test.ts \
  test/s4-macro-stop-and-equivalence.test.ts \
  test/recipient-privacy-next10.test.ts \
  test/agent-reconstruct.test.ts \
  test/agent-http-do-boundary.test.ts
```

Observed: **11 files, 175 tests passed**, no skipped cases in this selected run. Execution inputs and assertions were unchanged. The initially attempted nonexistent `build:served-stage` command failed before tests ran, then the repository-defined `build:watch-stage` command above succeeded. A tooling typo is not a product regression or a passing acceptance result.

## Remaining boundaries

No production API, hosted world, provider setting, migration, deployment or billing operation was performed. The historical R4 matrix states and hosted receipts retain their own pins. These five execution slices require no speculative product rewrite. Exhaustive new grammar acceptance, actual hosted revocation, real assistive technology assessment and later forty-slice evidence remain separate work.
