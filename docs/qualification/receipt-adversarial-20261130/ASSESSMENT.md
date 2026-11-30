# Receipt adversarial qualification, slices 26-30

Date: November 30, 2026 UTC. Baseline: `2133e17`. Tested implementation:
`863d0b622806f14cc115c2680f0f8e12d1e304be`.

## Scope and evidence boundary

This packet exercises the actual offline `scripts/verify_qualification_receipt.py`
CLI using synthetic receipt and independent manifest files. It verifies bounded
parsing, recorded consistency, safe rejection and input preservation. It does
**not** establish authenticity, signatures, actual execution, hosted acceptance,
production version truth, or trustworthiness of the operator's manifest. No
historical receipt was changed. No provider, network, production or billing work
was performed. Reviews remain the user's responsibility.

## Per-slice outcomes

| Slice | Actual CLI observations | Result and boundary |
|---|---|---|
| 26: duplicate keys and ambiguous decoding | Rejects duplicate decoded keys at every object depth, including escaped aliases. Otherwise-consistent fixtures with a stale source key hidden before the correct source key now exit 2 for both receipt and manifest. | Fixed genuine last-key-wins ambiguity. No claim of receipt authenticity. |
| 27: nonfinite, encoding and resource bounds | Rejects NaN, signed infinity, exponent overflow, invalid UTF-8, UTF-16 autodetection, BOM, unpaired surrogate, depth above 64, more than 100,000 decoded nodes, and input above the existing 2 MiB cap. A 64-container valid receipt passes, 65 fails. Brackets, escaped quotes/backslashes and Unicode within strings do not spuriously count as depth. | Fixed parser permissiveness and added explicit depth/node limits. Depth is bounded before recursive decoding. Byte cap bounds parsing allocation, node cap is checked after decoding. These are bounded local fixtures, not a load or OS-memory guarantee. |
| 28: required-check declaration shape | Every required non-G3 gate must be present with a nonempty list of unique, nonblank string names. Missing/extra gate keys, duplicate names, wrong container types and wrong element types fail. Unrelated successful receipt checks cannot replace manifest-declared names. | Fixed ignored extra gate declarations, duplicate names and whitespace-only names. Extra receipt checks remain compatible only when strictly true. Names remain independently supplied by the manifest, not invented by the verifier. |
| 29: source/run/world/version binding | All six existing bindings are tested for mismatched values and equal-but-invalid types. Matching bindings do not bypass run/source/world constraints. Production before/after version controls now require a nonblank string, rather than equal truthy booleans, numbers or containers. | Existing cross-source rejection characterized, genuine production-version type acceptance fixed. Still cannot detect coordinated forgery of both inputs or independently verify any version. |
| 30: safe malformed/private input and preservation | Malformed secret-bearing JSON, invalid bytes and missing private-named paths emit only the input-error rule with exit 2 and empty stderr. Privacy failures emit the redaction rule with exit 1, without echoing rejected values. Valid fixtures exit 0 and retain the consistency-only claim. Every file-backed fixture checks both input files byte-for-byte after the CLI. | Safe diagnostic and no-input-mutation behavior verified across positive, malformed and semantic-negative cases. No real secret was used. |

## Reproduction and results

Interpreter: `/home/myslef/projects/noema-audit/.audit-venv/bin/python`.
Run from the isolated receipt checkout:

```bash
/home/myslef/projects/noema-audit/.audit-venv/bin/python -m pytest \
  tests/test_verify_qualification_receipt.py \
  tests/test_collect_isolated_r4_receipt.py -q
PATH=/home/myslef/projects/noema-audit/.audit-venv/bin:$PATH \
  python .agents/machine.py go VERIFY
PATH=/home/myslef/projects/noema-audit/.audit-venv/bin:$PATH \
  python .agents/machine.py go REVIEW
git diff --check
trail check --base 2133e17
```

- TDD before decoding/declaration implementation: **26 failed, 76 passed**.
- Separate production-version type TDD: **5 failed, 149 deselected**.
- Final actual-CLI verifier plus metadata-collector regression suite:
  **158 passed**, no skips. The verifier file accounts for **154 tests**.
- Formal repository VERIFY to REVIEW gate: **785 passed, 31 skipped,
  4 warnings**, agents contract and state-machine checks passed.
- Optional official-client/device E2E and PostgreSQL checks remain skipped for
  unavailable prerequisites. They are not acceptance evidence. Specs artifact
  checks were available from the existing sibling Noema-Specs checkout.
- `git diff --check`: passed. `trail check --base 2133e17`: no conflicts,
  two unrelated lexical suggestions examined. Input-byte equality here concerns
  immutable verifier files, not response bytes after a world restart.

External local logs are retained in the session scratch as
`recovery40-receipt-red.log`, `recovery40-receipt-version-red.log`,
`recovery40-receipt-green.log`, and `recovery40-receipt-formal.log`. No raw
malformed/private test values or historical receipt contents are copied here.
