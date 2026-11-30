# Qualification source stability

Status: SOURCE-ONLY LOCAL QUALIFICATION TOOLING. Recorded 2026-11-30. This does not accept Draft RFC-0145 or qualify a deployment.

## Failure prevented

The civilization runner previously printed candidate source fingerprints before running its actual Gateway/DO/SDK campaign, but did not check them again. A source tree changing during the run could therefore produce exit 0 and a schema PASS receipt associated with the earlier bytes. Six tests-first regressions captured that assertion failure before implementation, one for each source domain.

`scripts/qualify-civilization.py` now compares the same source domains before and after the test subprocess:

- Hosted runtime TypeScript source and TypeScript tests.
- Official client Python source.
- Orin Python source when explicitly selected.
- Specs JSON source when explicitly selected.
- The qualification runner itself.

The initial record preserves the existing source fields and adds `runner_source_sha256`. The final record includes `source_stability`, sorted `changed_sources`, sorted `unreadable_sources` and `source_sha256_after`. A changed or newly unreadable source returns nonzero even when the subprocess succeeds. A failing subprocess retains its failure exit code. Schema PASS is withheld on drift, and unselected Specs still reports NOT_RUN.

## Evidence and limits

OBSERVED: initial six drift regressions failed as assertions while three inherited/digest tests passed. After repair, `../civilization-sdk-venv/bin/python -m pytest -q tests/test_civilization_runner.py --basetemp ../civilization-stability-pytest` passed 16 tests in 0.26s at 17:00Z. These cover six changed-source and six unreadable-source cases, unchanged runs, failed child exit preservation and actual digest sensitivity to file addition, edit and deletion. Python compilation and whitespace checks passed.

These focused tests simulate the child process and injected drift. At 17:14Z, the actual frozen SDK/Orin/Specs/Gateway/DO campaign passed 51 tests across 13 files with zero skips, raw hosted schema PASS, source stability PASS, and empty changed/unreadable source lists. Candidate source `6c5090a51bc01b5677f2c278a571d82487533598`, paired revisions, both source-hash boundaries and log fingerprints are preserved in [the resilience receipt](civilization-resilience-receipt.json). The original two unaccepted lifecycle-hold proposal failures remain NOT_QUALIFIED, not passing campaign evidence.

Before/after digests detect persistent boundary differences, not a transient edit restored before the final read. They do not make the run hermetic, authenticate repositories, establish contract acceptance, bind a released distribution or prove deployed runtime identity. Existing source digest field scopes remain explicit; this is not an inventory of every toolchain or environment input.
