---
title: Bound campaign workers instead of relaxing conformance deadlines
author: Daniel
date: 2026-11-30
branch: feat/civilization-observation
id: l-cac07e5b
scope: repo
status: active
src: agent
touches:
  - scripts/qualify-civilization.py
  - tests/test_civilization_runner.py
---

## Decided
The actual civilization qualification runner defaults to two Vitest workers and permits an explicit positive --max-workers override. Record that value with the full executed command. Multiple heavy Gateway/DO campaigns sharing a CPU can exceed unchanged per-test deadlines even when source hashes are stable. Bounded scheduling changes resource contention, not acceptance semantics.

## Tried and ruled out
Running the parent campaign without concurrent full-suite jobs was insufficient because its Vitest child still used unrestricted default worker concurrency. The retained paired failure had 66 passes and one frontier timeout. After the bounded-worker change, the same complete 16-file actual SDK/Orin/Specs campaign passed all 67 tests with schema and six-domain source stability PASS. This supports the contention hypothesis, not a universal performance guarantee.

## Watch out
Never raise deadlines, retry automatically, omit campaigns or change failing assertions to cure scheduling contention. Test the actual main command, exhaustive dynamic selection, invalid limits, failure exit propagation and source drift. Source stability alone cannot turn a failed aggregate into PASS. In the code: scripts/qualify-civilization.py, tests/test_civilization_runner.py, tests/test_civilization_runner_workers.py and docs/qualification/civilization-runner-workers.md.
