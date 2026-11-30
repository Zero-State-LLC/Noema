# Bounded oversized HTTP upload rejection

Recorded 2026-11-30, source/test freeze at 18:40Z. This is the offline Chamber stdlib HTTP gateway, not the hosted Worker.

## Root integration verdict at 18:43Z: FAILED

The focused receipts below are not full-suite clearance. Root ran the unchanged mandatory owning Python suite on the frozen candidate: **651 passed, 1 failed, 46 skipped in71.56s**. The original legacy `test_http_rejects_oversized_request_body` now receives HTTP413 headers but raises `ConnectionResetError: [Errno54]` during `exc.read()` at `tests/test_phase12_identity_auth.py:446`. Thus SHUT_RD/ENOTCONN alone does not establish reliable complete rejection delivery. No new repair or rerun follows this second same-cause full-suite failure until the user clears the working-contract gate.

Actual failed log, despite its preselected name: `../civilization-http-body-owning-python-green.log`, SHA256 `94bd987f7f29bd08e872e556e18572c5ddfb394b1b29a5645c9b3bf42dd25187`. Frozen candidate source SHA256 `2c53cb14bb786528e86faef05f8874501f7ef3c146dde50779ea648d4d00faef`; new test SHA256 `936b7aa808354e520ac4391e40852abd15bac11ec1fe69bd29c3665dc519fed4`. Both source/test remain uncommitted and unpushed. Noema#1014 remains OPEN. Historical focused evidence below is preserved, not a claim that the full failure is fixed.

## Diagnosis and assertion-first evidence

The owning Python run reported `641 passed, 1 failed, 46 skipped`. The unchanged `tests/test_phase12_identity_auth.py::test_http_rejects_oversized_request_body` received `urllib.error.URLError(ConnectionResetError(54))` while writing its upload instead of the required HTTP 413 JSON rejection. Original owning log: `../civilization-worker-cap-owning-python.log`.

Trail identified `make_handler.Handler._read_json` at `src/noema/gateway/http_server.py:129-145` and `_json` at `:106-117` before this patch. The length check correctly rejects before reading or parsing an oversized body. However, immediately closing the connection with unread incoming TCP data could reset the connection while the client was still sending. This is transport cleanup, not a reason to accept the body or bypass authorization.

Before any production source edit, a minimized actual-handler loopback test was added. It gates `ThreadingHTTPServer.finish_request` until the client has queued its upload and constrains that accepted socket's receive buffer to 4096 bytes. It does not replace or override the gateway handler. The test requires the full HTTP 413 response and clean EOF, not tolerance of connection reset. Result: **1 failed, 1 passed in 1.98s**, `ConnectionResetError: [Errno 54] Connection reset by peer` in raw socket `recv`. RED and hypothesis were sent to the coordinator before source edits. Receipt: `../http-oversized-red.log`.

The first shutdown-read fix passed that regression and the unchanged legacy oversized assertion. A subsequently added half-closed-upload control exposed a second real edge: Darwin can return `ENOTCONN` from `shutdown(SHUT_RD)` after the client has closed its write half, although the server's response half is still usable. This control failed with `RemoteDisconnected`, with the server traceback showing errno 57. That RED and the proposed errno-specific correction were reported before the follow-up source edit. Receipt: `../http-oversized-halfclosed-red.log`.

## Attempted narrow repair, not integration-qualified

Only the existing `RequestEntityTooLarge` catch changes:

1. Set `close_connection = True`.
2. Disable receipt with `socket.shutdown(SHUT_RD)` before writing the rejection. This delegates discard to the kernel instead of reading the advertised body into memory or waiting for the sender.
3. Tolerate only `errno.ENOTCONN`, allowing an already-half-closed uploader to receive its rejection. Other shutdown errors are not hidden.
4. Return the existing 413 / `PAYLOAD_TOO_LARGE` JSON body, now explicitly advertising `Connection: close`.

`MAX_REQUEST_BODY`, `_read_json`, authentication, route dispatch and accepted-body parsing are unchanged. There is no userspace drain loop, advertised-length allocation, timeout increase, slow-client wait, retry or oversized-input acceptance. The socket is not reused for another request. This does not promise that an arbitrarily large sender which never reads responses can finish an unbounded upload successfully.

## Focused coverage and results

`tests/test_http_oversized_transport.py` contains ten actual-handler controls:

- Queued oversized bytes with deterministic small-receive-buffer transport pressure must preserve the complete 413 response and clean EOF.
- An ordinary eager oversized `http.client` upload must receive 413 JSON.
- Empty, partial and extremely large advertised (`10**18`) uploads must finish the handler before the client supplies any more bytes, without client EOF or an upload-read timeout.
- A client that has already half-closed its upload still receives 413.
- Under-cap JSON, malformed JSON, a non-object JSON body and an exactly-262144-byte valid object retain the existing authentication or validation rejection. A valid exact-cap body is not incorrectly rejected as oversized.
- An action-mutation sentinel must never run. Runtime sessions remain empty and no world router is created on the partial/huge and under-cap action controls.

All transport waits remain bounded at their original new-test values: socket timeout 2s, test gate wait 2s and handler-finished assertion 1s. No application timeout changed.

Final macOS command:

```sh
../civilization-sdk-venv/bin/python -m pytest -q \
  tests/test_http_oversized_transport.py tests/test_phase12_identity_auth.py \
  --basetemp=../http-oversized-final-v2
```

**25 passed in 18.50s**, comprising all ten new controls and all fifteen unchanged legacy identity tests. Receipt: `../http-oversized-final.log`. `git diff --exit-code -- tests/test_phase12_identity_auth.py` exited 0. `git diff --check` exited 0.

Final Linux command used an already-local Python image, no image pull, a read-only source mount, an ephemeral `/tmp` and `--network none`. Existing pure-Python pytest dependencies were streamed into the container, not installed or downloaded:

```sh
set -o pipefail
COPYFILE_DISABLE=1 tar --no-xattrs \
  -C /Library/Frameworks/Python.framework/Versions/3.14/lib/python3.14/site-packages \
  -cf - pytest _pytest pluggy iniconfig packaging pygments py.py |
  docker run --rm -i --network none --read-only --tmpfs /tmp \
    -v "$PWD:/repo:ro" -w /repo -e PYTEST_DISABLE_PLUGIN_AUTOLOAD=1 \
    python:3.12-slim-bookworm sh -c \
    'mkdir /tmp/deps; tar -xf - -C /tmp/deps; python -c "import platform; print(platform.platform()); print(platform.python_version())"; PYTHONPATH=/repo/src:/tmp/deps python -m pytest -q -p no:cacheprovider tests/test_http_oversized_transport.py --basetemp=/tmp/pytest'
```

**10 passed, 2 warnings in 7.59s**, Python 3.12.16, Linux 7.0.14 linuxkit aarch64/glibc 2.36. The two warnings are preexisting invalid escapes in `src/noema/gateway/ui.py:506`. Receipt: `../http-oversized-linux-pytest.log`. Local image ID: `sha256:935c3c5b12357a7e10caa9c1e6ca5692344d97cf229832ef584be2cec9fc03df`.

An earlier Linux test-fixture run reported 9 passed / 1 failed because the artificial 4096-byte receive buffer also throttled the accepted exact-cap control past its unchanged 2s socket timeout. That pressure is relevant only to the queued-close race. The fixture was corrected to apply it only when using the queued-upload gate, without changing the handler, body, expected status or timeout of that control. The earlier failure is retained in `../http-oversized-linux-buffer-control-red.log`. Initial Docker pytest setup probes also lacked locally visible pytest packages, then `py.py`; the final command above supplied the complete existing pure-Python dependency set without networking or configuration changes. A six-case direct-function Linux probe passed before the full real-pytest result, but is not a substitute for that final result.

## Frozen SHA-256 receipts

| File | SHA-256 |
|---|---|
| `src/noema/gateway/http_server.py` | `2c53cb14bb786528e86faef05f8874501f7ef3c146dde50779ea648d4d00faef` |
| `tests/test_http_oversized_transport.py` | `936b7aa808354e520ac4391e40852abd15bac11ec1fe69bd29c3665dc519fed4` |
| unchanged `tests/test_phase12_identity_auth.py` | `356902b0e52240e85b0c848e731ad6259ba00ff9667c9ccca1db3e28901e0aa7` |
| `../http-oversized-red.log` | `081b4f8cfe55b12eae35a39b9ffdcdbd1f66674d00505b121d538495bce9dc12` |
| `../http-oversized-halfclosed-red.log` | `4da459fd9501d7a051230bfa91f98984daf841891a34f7e6eee75492524e595e` |
| `../http-oversized-final.log` | `3068324c1d918cf8f07b227ec95ed33a0a1b727b565987443c40669f07267339` |
| `../http-oversized-linux-pytest.log` | `4611fe0e1569b8a8208b4c5058904b80aabda9a76268c836e35675895442c420` |
| `../http-oversized-linux-buffer-control-red.log` | `b901fccc186c3ccf69817c92389e10b47063b0fb73f99c06109a3fc619a3932b` |

## Scope and handoff

The assigned worker changed only the gateway source, the new transport test and this document. No existing test was edited or assertion weakened. No full owning Python or native campaign was run by this worker. No commit, push, machine-state transition, production operation, secret access or external network access occurred. The coordinator owns integration, full checks, independent review and landing. These focused receipts are not a claim that the owning suite is now green or that anything is merged or deployed.
