# Bounded civilization qualification workers

Status: source repair qualified locally, 2026-11-30. Noema#1013. Independent review and final-head CI remain separate. This is a local source qualification change, not a production runtime, test deadline, release or deployment change.

## Reproduction and hypotheses

The retained pre-repair actual SDK/Orin/Accepted-Specs campaign on executable source `ea7db6dc7853ba180066a0f2df30eda4173af3b4` failed with 66 passed and one timeout, zero skips. `civilization-frontier-utility.test.ts` constructed-route case took 5287ms against its unchanged 5000ms deadline. Aggregate `schema_validation` correctly reported FAILED, while six source domains remained stable. The earlier concurrent full native/campaign/Python run also exceeded unchanged deadlines. Neither unsuccessful run is replaced or relabeled by this repair.

Ranked hypotheses before intervention:

1. The actual campaign runner delegates every selected file without bounding Vitest workers. Limiting worker concurrency should reduce per-test scheduling contention without changing assertions or selected tests.
2. The constructed-route campaign has independent intrinsic slowness. It would still exceed the deadline with bounded workers and require separate profiling.
3. Other work on the shared desktop dominates CPU scheduling. An explicit cap can reduce this runner's contribution but cannot guarantee timing on an arbitrarily saturated host.

Observed at 18:26Z: Node v22.23.1, Vitest 5.0.5, `os.availableParallelism()` and logical CPU count both 10. `workers/noema/vitest.config.ts` contains setupFiles only, with no worker cap. Other desktop processes were active. No unrelated process was stopped or modified.

## Intended repair and regression seam

`--max-workers` is a positive integer, default 2. It appends the supported Vitest `--maxWorkers=N` flag to the otherwise unchanged exhaustive sorted command. The printed evidence records `max_workers`. This conservative local default is configurable, not a promise of a universal optimal worker count.

Selection remains every `civilization-*.test.ts` plus the four mounted material/identity/social/repair controls. The repair does not set testTimeout, install dependencies, disable file isolation, introduce automatic retries, suppress a failing exit, or turn partial schema success into aggregate PASS. Before/after source provenance remains mandatory.

Independent assertion-first controls exercise actual runner `main()` with subprocess capture, not a replacement command builder. Root owns source and existing selection assertion adaptation. The independent implementer owns only new scheduling control tests and their detailed test receipt.

## Validation

- Before source repair, the independent actual-main command assertion failed because `--maxWorkers=2` was absent. After repair, the unchanged independent controls passed 13 tests. Existing runner selection/provenance controls passed 16 tests, with their path slice explicitly adapted to assert the new flag rather than weakening selection.
- A diagnostic route-only run with one worker passed both route controls. The constructed-route case took 1405ms, versus the retained 5287ms timeout. This narrowed the intrinsic route-slowness hypothesis but was not aggregate acceptance.
- The complete actual paired campaign using the repaired default passed **67 tests across 16 files, zero skips**, 18.89s. The constructed-route case took 1257ms, unchanged 5000ms deadline. Aggregate full-schema validation PASS, six-domain source stability PASS, no changed/unreadable sources. Runtime and TypeScript test source hashes match the failed run. This is evidence for worker contention as the actionable cause, not a claim that arbitrary desktop saturation cannot cause a timeout.
- The printed command contains all 16 selected files and exactly `--maxWorkers=2`. Isolated file workers are still spawned over the run; the cap limits simultaneous workers, not the total count of isolated file processes.
- Runtime source SHA256: `e55505a2f0afa3ecf87de2a040c0d7ecc6d57a3c2ae24bc586d4e9c86295d04f`. Runtime test SHA256: `873991e8b4498aca406fd88bc15c053218bb62c7f800963f15fb1feeb6bf5468`. Repaired runner digest: `648fea1f4086eb9425225efa344a0c81f18e5f6bf719bc850e961a818fc5745d`.
- Paired sources: official SDK `d172ded94e3fd67229ccb97b8a386a8a15b878be`, Orin `75a3645ebfbd9329f4e173732893554f5e372d42`, Specs reviewed source `41f73d986f259af8184a134db10b9434572b89cb` already merged canonically via `abb7d18795299a4e22595678a4a88bce2007f198`. Root qualification began from `d7f4ddde5296ee4864e22c7c076be55d96126f62` with the runner diff shown in this slice, not a claim that the earlier commit already contains the cap.

Reproduce with existing dependencies only:

```sh
../civilization-sdk-venv/bin/python scripts/qualify-civilization.py \
  --client-path ../noema-civilization-client \
  --orin-path ../noema-civilization-orin \
  --specs-path ../noema-civilization-specs \
  --validation-python ../civilization-sdk-venv/bin/python
```

Use `--max-workers 1` for an explicit serial worker budget, or another positive integer suitable for the host. This does not change test deadlines. Tests remain local actual-module/platform-fixture evidence, not PostgreSQL durability, production recovery, deployed behavior or resident agent effectiveness. Historical failed receipts remain preserved in `civilization-owner-decisions-receipt.json`; this new receipt supersedes their current blocker verdict only for this repaired runner.
