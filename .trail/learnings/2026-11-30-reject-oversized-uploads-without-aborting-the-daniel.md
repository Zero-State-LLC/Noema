---
title: Reject oversized uploads without aborting the HTTP response
author: Daniel
date: 2026-11-30
branch: feat/civilization-observation
id: l-392120ce
scope: repo
status: active
src: agent
touches:
  - src/noema/gateway/http_server.py
---

## Decided
For the offline Chamber gateway, preserve header-level oversized-body rejection but stop receiving the rejected upload before closing and explicitly advertise Connection: close. Tolerate only ENOTCONN from read shutdown so a client that has already half-closed its upload can still receive the existing 413 response. This does not change the hosted Worker.

## Tried and ruled out
Immediate close with unread TCP input produced an actual connection reset instead of the required HTTP error. The deterministic loopback regression queues bytes behind the real handler and uses a small receive buffer. Blindly calling shutdown(SHUT_RD) then exposed a second Darwin edge: ENOTCONN suppressed the usable response half. Unbounded userspace body draining would instead allocate or wait on untrusted advertised input and is not an acceptable fix.

## Watch out
Read-shutdown behavior is not a portable full-duplex graceful-close guarantee. Keep actual queued/partial/huge/half-closed tests on supported platforms and do not promise successful unlimited uploads from a peer that never reads the rejection. Linux and macOS focused tests passed in this change. Apply artificial small-buffer pressure only to the queued-close regression, not accepted-body controls. In the code: src/noema/gateway/http_server.py and tests/test_http_oversized_transport.py. Full provenance and intermediate REDs: docs/qualification/http-oversized-transport.md.
