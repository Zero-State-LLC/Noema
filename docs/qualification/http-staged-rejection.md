# Staged oversized-upload rejection

Status: exact source fcf9290409682403e7ee145f10eae9f03282818d independently reviewed with no major issues and required source CI successful. Source landing remains gated, not merged or deployed. Offline Chamber stdlib HTTP gateway only. User cleared the previous repeated-failure gate with `continue` at 2026-11-30T18:49:43.701Z. This does not authorize production, release, installation, fleet or settings changes.

## Reproduction and diagnosis

The prior SHUT_RD/ENOTCONN candidate is not this repair. It passed focused macOS25/Linux10 but failed the unchanged full owning Python suite with651 passed/1 failed/46 conditional skips. The legacy oversized test received413 headers, then its JSON-body read raised ConnectionResetError54. That negative evidence remains unchanged in `http-oversized-transport.md` and `civilization-runner-workers-receipt.json`.

An independent new actual-network regression gates the stdlib socket writer after it sends real413 headers. The client sends8192 real TCP upload bytes before allowing the handler to send its body. No handler result, parsing, authorization or TCP receive outcome is substituted. On the frozen prior source SHA2562c53cb14bb786528e86faef05f8874501f7ef3c146dde50779ea648d4d00faef, the test failed in1.26s: status413 and Connection:close assertions passed, response.read raised reset54, and the actual server body write raised BrokenPipe32. Root source was unchanged until that assertion RED was reported.

Ranked hypotheses before intervention:

1. Late input after SHUT_RD still triggers reset before the full response is consumed. A response-first write-half-close with bounded discard should make the same late-upload test green.
2. Separate header/body writes alone explain the issue. This predicts that coalescing writes would be sufficient without staged cleanup. The implemented experiment leaves `_json` writes unchanged, so a successful result instead supports staged teardown.
3. The stdlib final socket close occurs too early. Keeping the receive side alive briefly after sending the response should protect complete delivery without altering accepted request semantics.

RFC9112 section9.6 describes the reset hazard and staged write-half-close followed by reading before full close. Python socket documentation distinguishes SHUT_WR from SHUT_RD and notes platform-dependent behavior. This repair applies that pattern with explicit defensive bounds rather than trusting SHUT_RD as portable unread-input disposal.

## Narrow implementation and limits

The existing length rejection remains before reading/parsing oversized JSON. `MAX_REQUEST_BODY` remains262144bytes. The413 error body and every accepted-body/auth/malformed-body behavior remain unchanged.

Only the oversized rejection path sets close_connection, sends the complete existing413 JSON with Connection:close, flushes, then calls `_finish_rejected_upload`. The helper:

- shuts down the write half only, after response transmission;
- discards at most1048576bytes in chunks of at most65536bytes;
- uses an absolute250ms monotonic deadline, not an idle timeout that each new chunk can extend;
- stops on EOF, timeout, disconnect, byte cap or deadline and restores the original socket timeout;
- never parses or dispatches drained input and never reuses the connection for another request.

Existing `rfile` may already contain prefetched input. The handler never parses that rejected input again. Direct socket discard controls only remaining kernel/in-flight input. Memory does not scale with advertised Content-Length. The byte/time limits deliberately bound cleanup of incomplete or hostile uploads. They are not a guarantee of graceful delivery to an arbitrarily slow or unbounded attacker after the limits expire.

## Feedback loops

- Independent real TCP late-upload regression: assertion RED before root source repair, unchanged assertions after repair. Existing queued upload, silent/partial/huge advertised length, client half-close, accepted-cap, malformed-body and unauthorized-body controls remain mandatory.
- Root deterministic helper tests in `tests/test_http_rejection_cleanup.py`: **6 passed**, proving flush-before-SHUT_WR ordering, exact1MiB/64KiB bounds, absolute250ms deadline under repeated input, timeout/reset/EOF/shutdown cleanup and timeout restoration. These synthetic socket controls complement, not replace, real TCP and the original legacy integration test.
- Independent focused actual-network validation: **13 passed in10.12s**, including12 real transport cases and the unchanged original legacy oversized-body assertion. The added persistent uploader sends1byte/10ms and must not extend cleanup beyond the unchanged1s completion assertion.
- Full owning Python command: existing virtualenv on PATH, `python3 scripts/check_agents_md.py && python3 .agents/machine.py check && python -m pytest -q -ra`. **660 passed, 46 existing conditional skips, 9 warnings in65.46s**, exit0. This includes the unchanged legacy oversized-body assertion. No retries, deselections or new skips. Log `../http-staged-full-owning-python.log`, SHA256 `b9ffa35c8678b603cfd0a5a9a013b6b5f8c8643a1b5d13f11fbce2bb129744c7`.
- Linux final actual-network, helper and full legacy identity-auth subset: **33 passed, 2 existing UI escape warnings in10.09s**, Python3.12.16/Linux7.0.14aarch64/glibc2.36. Existing image `python:3.12-slim-bookworm` ID935c3c5b12357a7e10caa9c1e6ca5692344d97cf229832ef584be2cec9fc03df, read-only repo mount, tmpfs, no network/pull/install. Existing pytest pure-Python dependencies were streamed into tmpfs. Command inside image: `PYTHONPATH=/repo/src:/tmp/deps python -m pytest -q -p no:cacheprovider tests/test_http_oversized_transport.py tests/test_http_rejection_cleanup.py tests/test_phase12_identity_auth.py --basetemp=/tmp/pytest`. Log `../http-staged-linux-final.log`, SHA256 `fbc9ca24a65ee04c67b261baff4c140482f12a27db4b727082b7c552d14e9f49`.
- Scoped Ruff, `git diff --check`, AGENTS size and workflow-machine checks pass. Source SHA256 `218d33fb54b1f222491fc400b3327ed41389fb3827e69ff23de8ea075c13182d`; actual-network tests `02ae745b12cb907723329134b0413568712bbf2747be94f12157b649ed3985de`; synthetic helper tests `70eaa024db19620e38d21f498574174a1708ba718f5fe0240864a38554c38d2f`. Legacy test file stays SHA256 `356902b0e52240e85b0c848e731ad6259ba00ff9667c9ccca1db3e28901e0aa7`.
- A second complete owning Python guard on committed source `fcf9290409682403e7ee145f10eae9f03282818d` passed **660 tests with46 existing conditional skips**,9 warnings in65.98s, exit0. Log `../http-staged-committed-owning-python.log`, SHA256 `4973c83e645c77d143e627cd3cc8d01324bb7790a3bbd2347425b284967690f2`. These are two complete runs, not1320 distinct tests.
- Fresh independent Codex receipt7288718061 at2026-11-30T19:01:12Z explicitly reviewed fcf9290409 and reported no major issues. It is substantive source review, not an inferred formal approval. Exact-source CI run46490284887 passed both required checks: build/job142100741541 and Worker regression/job142100742472. Optional Supabase Preview was skipped. Final documentation-head checks are verified separately without changing executable source.
- Machine-readable source, log hashes, independent review and CI evidence: `http-staged-rejection-receipt.json`. Prior failed receipts remain historical, not rewritten as successes. Normal auto-merge remains disabled, so this qualification does not authorize direct/admin source landing or settings changes.

No legacy test assertion, timeout, skip or retry has been added or relaxed. Hosted Worker/TypeScript source, runner source, official SDK, Orin and canonical Specs remain unchanged by this offline transport patch.
