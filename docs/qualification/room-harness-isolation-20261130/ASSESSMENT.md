# Room browser harness: approved-core followthrough

Observed November 30, 2026 UTC. This is the room-only followthrough to the
public/trace harness packet, not an assertion that the earlier two-harness
packet already covered every approved core harness.

Baseline room harness: `2450386`. Executable source:
`cb60b53e63c5097a4e1ae27817c51023aa4dec15`. Both the clean reproduction and retained
normal-run receipt were generated before this documentation-only packet, with
`source_tree_clean: true`. The new probes use `*.acceptance.mjs` names so they
are not accidentally collected as Vitest suites. The earlier branch's three
Node-test filenames were not renamed here, because the coordinator owns their
integration-side discovery fix.

## Actual checks and outcomes

- **Post-launch assertion:** real Chromium is launched, a wrapper deliberately
  throws before page creation, and the parent observes owned descendants stop,
  the listener refuse connections, the generated executable bundle disappear,
  and no success receipt. This already passed on baseline and remains covered.
- **Supported interruption:** send SIGINT and SIGTERM separately while real
  launched browser page creation is suspended. Baseline room evidence is
  **one pass, two failures**: SIGINT leaves its bundle and SIGTERM does not exit
  within ten seconds. Repaired room evidence is **four passed, zero failed,
  zero skipped**, including the full normal-run test below. Signals exit with
  130/143 after cleanup. Linux process observations and emergency cleanup are
  bound to observed `/proc` start identities, not process-name matches.
- **Outbound guard positive controls:** an actual browser navigation to the
  reserved `.invalid` control URL reaches the route guard and is aborted, and
  a deliberate application-fetch guard call throws and increments once. The
  actual authenticated room fixture then makes zero outbound application
  fetches. The renderer permits loopback requests only, with exactly one
  deliberate blocked browser request and zero unexpected browser requests.
- **Full local rendering and bindings:** twelve actual Chromium screenshots,
  six frames at each of 375x812 and 1365x900, retain literal text, geometry,
  legal-route/hint and deterministic-permutation checks. The receipt binds a
  fresh UUID, source commit, declared source hashes including the resource
  owner, timestamp, browser version and every screenshot hash. Source hashes
  are checked again before publication.
- **No historical overwrite:** screenshot filenames now contain the fresh run
  UUID and use exclusive creation. The receipt uses the shared outside-checkout
  exclusive writer. Actual CLI retry against an existing receipt fails EEXIST,
  preserves all old receipt/screenshot bytes and leaves no new bundle or
  screenshots. A further default-output run succeeds with distinct UUID and
  screenshot names, preserving the first receipt. The old fixed output names
  are no longer default write targets.
- **Truthful publication:** the final permutation assertion, source comparison,
  browser/listener/bundle cleanup and listener-closed observation all precede
  receipt publication. Screenshots are buffered until these checks pass. If
  publication fails, only newly created screenshots from this invocation are
  removed, never an existing file that failed exclusive creation.

The clean committed-checkout repetition used `REQUIRE_CLEAN_HARNESS=1`, so an
untracked or dirty source checkout cannot silently satisfy this evidence run.
It used an existing esbuild installation through an owned ignored adapter, not
a fresh dependency installation or a second machine.

## Evidence

- `baseline-red.tap`: genuine room-specific baseline failure transcript, with
  two whitespace-only diagnostic lines normalized for repository checks.
- `clean-green.tap`: four clean-source actual-browser checks, no skips.
- `room-browser-3c3e9a4f-898b-4099-82d6-3cea971ea881-receipt.json`: fresh
  clean-source-bound receipt, Chromium `159.0.8154.6`, twelve cases.
- Twelve UUID-prefixed PNGs beside the receipt, with hashes verified against its
  `cases` records after copying into this new packet.

```bash
export PLAYWRIGHT_MODULE=/absolute/path/to/playwright/index.mjs
export CHROME_EXECUTABLE=/absolute/path/to/chrome
REQUIRE_CLEAN_HARNESS=1 node --test \
  workers/noema/scripts/room-browser-isolation.acceptance.mjs \
  workers/noema/scripts/room-browser-normal.acceptance.mjs
```

For a retained standalone run, set `JCODE_SCRATCH_DIR` to an existing directory
outside the checkout and run `node workers/noema/test/room-browser-qualification.mjs`.
Explicit `ROOM_RECEIPT` paths must be new outside-checkout files. Screenshot
files are written under the scratch directory, as named in the receipt.

## Boundaries

No room UI, renderer HTML/CSS, shared fixture, historical packet, provider,
production/hosted service or review operation was modified. This uses actual
Worker/DO handlers with local in-memory storage and an unchanged read-only HTML
wrapper around authenticated `play_text`, not an official client or human PLAY.
CSS viewports are not physical devices, comprehension studies or assistive
technology. Guard controls are not a host-level network sandbox or production
header proof. No SIGKILL/power-loss, arbitrary signal timing, fresh dependency
install, full transitive source hash coverage, hosted SQL durability or receipt
authenticity against a dishonest author is claimed. Downstream integration must
rerun source-specific qualification rather than relabeling this receipt.
