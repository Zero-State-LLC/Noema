---
title: Focused HTTP shutdown tests do not clear full transport guard
author: Daniel
date: 2026-11-30
branch: feat/civilization-observation
id: l-ca4fef6a
scope: repo
status: active
replaces: l-392120ce
src: agent
touches:
  - src/noema/gateway/http_server.py
---

## Decided
Treat SHUT_RD/ENOTCONN oversized rejection as an unqualified candidate, not a complete repair. Preserve the original legacy assertion and full negative receipt.
## Tried and ruled out
The candidate passed25 focused macOS and10 Linux tests, but the full owning Python suite still failed the unchanged test_http_rejects_oversized_request_body:651 passed,1 failed,46 skipped. It delivered413 headers then raised ConnectionResetError54 reading the JSON body at line446. Focused queued-body and half-closed controls did not prove delivery with all actual in-flight upload timing.
## Watch out
Same reset cause failed full integration before and after this candidate. No third repair or retry until the user clears the repeated-failure gate. Source2c53cb14 and new tests936b7aa8 stay frozen locally, uncommitted. Full failed log hash94bd987f7f29bd08e872e556e18572c5ddfb394b1b29a5645c9b3bf42dd25187, issue Noema#1014. Filename ending green.log is not a PASS verdict.
