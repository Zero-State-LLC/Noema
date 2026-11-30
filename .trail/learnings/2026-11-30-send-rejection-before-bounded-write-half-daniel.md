---
title: Send rejection before bounded write-half-close cleanup
author: Daniel
date: 2026-11-30
branch: feat/civilization-observation
id: l-cfc4968f
scope: repo
status: active
replaces: l-ca4fef6a
src: agent
touches:
  - src/noema/gateway/http_server.py
---

## Decided
In the offline HTTP gateway reject oversized length before parsing, send existing413 JSON first, flush and SHUT_WR, then discard in-flight input with both1MiB byte cap and absolute250ms monotonic budget,64KiB chunks. Restore original socket timeout and never dispatch drained bytes.
## Tried and ruled out
SHUT_RD before response passed focused queued/half-closed tests but reset the full legacy response body. Independent real TCP test gated the standard writer after actual413 headers, sent8192 late bytes and reproduced reset54/body BrokenPipe32 before this repair. Leaving separate _json writes unchanged and changing staged teardown made that same assertion pass. Full owning Python now660 passed/46 unchanged conditional skips, Linux actual transport+legacy+resource controls33 passed, no timeout or assertion weakening.
## Watch out
Discard is bounded cleanup, not acceptance or allocation of advertised Content-Length. An endlessly slow or large hostile uploader can exceed bounds; do not claim guaranteed graceful delivery beyond them. The real socket tests and full legacy guard complement synthetic exact byte/deadline tests. Preserve prior negative receipts and no production claim.
