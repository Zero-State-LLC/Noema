# Recovery forty: local browser harness isolation, slices 31-35

Observed November 30, 2026 UTC. Baseline: `2133e17`. Executable source:
`393c38cf8d626bfc0411f65e4e3ff1cc6eb0e86c` (repair `81c700b`, test ownership
hardening `393c38c`). The evidence was generated from the committed isolated
checkout with `source_tree_clean: true`, before this documentation-only packet.
No historical receipts, browser UI source, shared fixtures, provider settings,
production service, hosted world or review operations were changed.

## Results and falsifiers

| Slice | Executed check | Observed result and boundary |
| --- | --- | --- |
| 31 | Both real Chromium CLIs deliberately fail immediately after browser launch, before context creation. Observe process descendants, listener port, temporary bundle and success receipt absence. | Both assertions already cleaned up on baseline and still pass. This is new explicit coverage, not a newly repaired assertion-cleanup defect. |
| 32 | Send SIGINT and SIGTERM separately to each real launched CLI while context creation is suspended. | Baseline: both SIGINT cases leave bundles, both SIGTERM cases fail to exit within 10 seconds. Green: all four exit with 130/143, observed owned descendants stop, listener refuses connections, bundle is removed, no success receipt. |
| 33 | Each browser attempts navigation to `https://noema-outbound-control.invalid/probe` and the route guard records and aborts exactly that request. Public-handler CLI also deliberately calls its application-fetch guard. | Both browser positive controls pass. Public application guard throws and increments once before resetting the counter for the actual fixture run. Unexpected browser requests and fixture application fetches remain zero. This is a local guard witness, not a host-level network sandbox or production CSP proof. |
| 34 | Full real-browser CLI runs bind fresh run IDs, source commit, all declared source hashes including lifecycle helper, browser version and time. Public receipt also binds the observed configured synthetic world. Retry each CLI with an existing output path. | Both retries fail EEXIST after real qualification, leave original receipt bytes unchanged and remove temporary bundles. Helper tests also reject existing receipt symlinks and checkout-contained or symlink-aliased output/scratch paths. Historical receipts are not used as output targets. |
| 35 | Repeat all eleven tests from clean committed isolated checkout with `REQUIRE_CLEAN_HARNESS=1`. | **11 passed, 0 failed, 0 skipped**, about 11.7 seconds. Two fresh complete CLI receipts separately retained, both explicitly clean-source-bound. This is clean committed-checkout reproduction with supplied local dependencies, not proof of a fresh dependency install or a second machine. |

The baseline red transcript contains **2 passed, 4 failed**. It used the same
post-launch probes before the resource lifecycle repair. The initial partial fix
(signal listeners alone) still failed SIGINT because Playwright's default SIGINT
handler exits before the harness finally block. Both CLIs now disable Playwright
SIGINT/SIGTERM handling and let their own resource owner close the pending browser
launch, listener and owned temporary directory. Cleanup attempts every resource
even if another close fails. SIGKILL, power loss, pre-registration interruption
and malicious driver code are not claimed.

The PID observation uses Linux `/proc` start identities. Emergency cleanup only
signals processes with the exact observed identity, never a broad process-name
match. The Linux-only probes skip explicitly elsewhere. Real-browser tests also
skip explicitly if either the browser module or executable is not supplied.
The recorded run had no skips.

## Retained evidence

- `baseline-red.tap`: genuine baseline interruption failures. Four whitespace-only
  TAP diagnostic lines were normalized for repository whitespace checks, with no
  result or diagnostic content removed.
- `clean-green.tap`: eleven clean-source checks, including all six real-browser
  lifecycle probes and both full CLI overwrite-refusal runs.
- `trace-browser-30e6f991-4d14-4eac-94a8-f93b2789c035-receipt.json`:
  Chromium `159.0.8154.6`, 16 WATCH cases, two ordering cases, 14 consequence
  cases, source hash preservation and local listener closed.
- `public-handler-browser-c673735d-896e-43b0-8239-9120b2ac0c2b-receipt.json`:
  same Chromium version, two viewports, ten actual local handler responses,
  configured fixture world `test.hosted-canonical.transport-boundary`, thirteen
  world handler calls, eight local control-plane calls, listener closed.

These are new local receipts with unique names, copied from external scratch
only after completion. They preserve the limits of synthetic state/retained
in-memory storage, CSS viewports, shipped renderers and local loopback handlers.
They do not establish workerd/SQL durability, actual assistive technology,
physical devices, independent comprehension, hosted acceptance or authenticity
against a dishonest receipt author.

## Reproduction

From a clean checkout of the executable source, install the Worker lockfile's
dependencies by the project's normal method, or supply an existing esbuild
installation without modifying it. This run used an owned ignored
`workers/noema/node_modules/` directory containing only an esbuild symlink into
an existing dependency installation. A symlink for the entire `node_modules`
directory is not ignored by this checkout's trailing-slash ignore rules and
correctly causes the strict clean-source assertion to fail. No ignore rule was
weakened to conceal it.

```bash
export PLAYWRIGHT_MODULE=/absolute/path/to/playwright/index.mjs
export CHROME_EXECUTABLE=/absolute/path/to/chrome
REQUIRE_CLEAN_HARNESS=1 node --test \
  workers/noema/scripts/browser-harness-isolation.acceptance.mjs \
  workers/noema/scripts/local-browser-run.acceptance.mjs \
  workers/noema/scripts/browser-harness-normal.acceptance.mjs
```

The subprocess tests create and remove their own scratch directories. For
retained normal-run receipts, set `JCODE_SCRATCH_DIR` to an existing directory
outside the repository and run either `workers/noema/scripts/trace-browser-qualification.mjs`
or `workers/noema/scripts/public-handler-browser-qualification.mjs` with Node.
Default output names now include a fresh UUID. Explicit `TRACE_RECEIPT` or
`PUBLIC_HANDLER_RECEIPT` paths must be new files outside the checkout. Existing
paths fail rather than silently replacing a historical artifact.

Only declared source files are hash-bound, not the entire transitive build
closure. The clean source commit and browser version complement those hashes.
Any downstream source integration must rerun the checks and create its own fresh
receipts instead of relabeling these source-specific results.
