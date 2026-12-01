# Civilization runner worker-limit assertions

## Scope

`tests/test_civilization_runner_workers.py` imports the actual
`scripts/qualify-civilization.py` and invokes its `main()`. A temporary checkout
layout supplies SDK and dependency existence markers. Only the revision lookup
and subprocess execution are replaced. The captured Vitest command is the
runner's actual assembled command, not a duplicated implementation.

These are isolated runner-contract tests, not a native Worker campaign, SDK
integration receipt, production qualification or timing-performance proof.

## Assertion-first RED, 2026-11-30 18:27Z

Before implementation, this exact command was executed:

```sh
../civilization-sdk-venv/bin/python -m pytest -q tests/test_civilization_runner_workers.py::test_default_command_caps_workers_at_two
```

Result: exit 1, **1 failed**. The actual `main()` completed its captured Vitest
invocation and the assertion at line 72 failed:

```text
assert "--maxWorkers=2" in command
AssertionError: assert '--maxWorkers=2' in ['node', '.../vitest.mjs', 'run', ...]
```

This is a missing default-command limit RED, not merely an unsupported argparse
option RED. The recorded runner source digest was
`04ecef4ad1abf03bc2f50081da76112f1dc971c2306b0a8c68469907ab970e45`.
Full local output: `/Users/appliedalchemylabs/.jcode/scratch/civilization-runner-workers-red.log`.
Pytest also emitted seven cleanup warnings for an unrelated pre-existing
permission-restricted temporary directory. No cleanup or permission mutation was
attempted.

## Frozen checks

- Default command includes `--maxWorkers=2`, and metadata records integer `2`.
- Positive overrides `1`, `3`, and `12` each yield exactly one chosen worker flag
  and matching integer metadata.
- Zero, negative, noninteger and fractional values exit 2 before any subprocess.
- Selection remains the exhaustive sorted set of every `civilization-*.test.ts`
  plus the four explicit mounted controls, without duplicates or unrelated tests.
- The command introduces no timeout or retry flag. The invocation retains
  `cwd`, `env`, and `check=False`, without added subprocess deadline or retries.
- Nonzero worker exits propagate unchanged with one invocation.
- Source drift still returns 2 after successful execution and preserves an
  existing nonzero worker exit, reporting the changed source domain.

## Repair verification

After the coordinator source repair, the unchanged frozen test file was run at
2026-11-30 18:28Z:

```sh
../civilization-sdk-venv/bin/python -m pytest -q tests/test_civilization_runner_workers.py
```

Result: exit 0, **13 passed**, seven unrelated pre-existing temporary-directory
cleanup warnings, in 0.73s. Full local output:
`/Users/appliedalchemylabs/.jcode/scratch/civilization-runner-workers-green.log`.
No assertion was weakened or changed between RED and GREEN. This lane changed
only its new test and evidence files. No production source, baseline tests,
workflow, machine state, network, live world, commit or push was changed by this
lane.
