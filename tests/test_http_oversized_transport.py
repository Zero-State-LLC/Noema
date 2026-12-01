"""Actual loopback gateway transport regression controls."""
from __future__ import annotations

from contextlib import contextmanager
import http.client
from http.server import ThreadingHTTPServer
import json
import socket
import socketserver
import threading

import pytest

from noema.app.runtime import NoemaRuntime
from noema.gateway.http_server import MAX_REQUEST_BODY, make_handler


def test_late_upload_after_rejection_headers_preserves_complete_body(tmp_path, monkeypatch):
    """Deliver real late TCP input between the rejection headers and body.

    Only the standard socket writer's scheduling is gated. Its original write
    still sends every response byte, and the production handler is unchanged.
    This makes the in-flight upload window reproducible rather than relying on
    the client and handler threads winning a particular scheduling race.
    """
    headers_written = threading.Event()
    upload_sent = threading.Event()
    original_write = socketserver._SocketWriter.write

    def gated_write(writer, data):
        result = original_write(writer, data)
        if bytes(data).startswith(b"HTTP/") and b" 413 " in data:
            headers_written.set()
            assert upload_sent.wait(2), "client did not deliver the late upload"
        return result

    monkeypatch.setattr(socketserver._SocketWriter, "write", gated_write)
    with gateway(tmp_path) as (address, runtime):
        with socket.create_connection(address, timeout=2) as client:
            client.sendall(("POST /play/action HTTP/1.1\r\nHost: localhost\r\n"
                            f"Content-Length: {MAX_REQUEST_BODY + 1}\r\n\r\n").encode())
            try:
                assert headers_written.wait(1), "oversized headers were not rejected promptly"
                # The server has already rejected the length, but a legitimate
                # upload may still be arriving before its client reads 413.
                client.sendall(b"x" * 8192)
            finally:
                upload_sent.set()
            response = http.client.HTTPResponse(client)
            response.begin()
            assert response.status == 413
            assert response.getheader("Connection") == "close"
            assert json.loads(response.read())["error"]["code"] == "PAYLOAD_TOO_LARGE"
            assert runtime.sessions == {}
            assert runtime.router is None


@contextmanager
def gateway(tmp_path, ready=None, finished=None):
    runtime = NoemaRuntime(db_path=tmp_path / "transport.sqlite3")
    handler = make_handler(runtime)

    def forbidden_action(*args, **kwargs):
        pytest.fail("rejected transport/auth input reached world mutation")

    runtime.apply_player_action = forbidden_action
    # The queued-upload regression uses a small receive buffer to force unread
    # bytes, without changing TCP buffering for the accepted-body controls.
    class Server(ThreadingHTTPServer):
        def finish_request(self, request, client_address):
            if ready is not None:
                assert ready.wait(2)
            try:
                return super().finish_request(request, client_address)
            finally:
                if finished is not None:
                    finished.set()

        def get_request(self):
            connection, address = super().get_request()
            if ready is not None:
                connection.setsockopt(socket.SOL_SOCKET, socket.SO_RCVBUF, 4096)
            return connection, address

    server = Server(("127.0.0.1", 0), handler)
    thread = threading.Thread(target=server.serve_forever, daemon=True)
    thread.start()
    try:
        yield server.server_address, runtime
    finally:
        server.shutdown()
        server.server_close()
        thread.join(timeout=2)


def test_queued_oversized_body_closes_without_reset(tmp_path):
    ready = threading.Event()
    with gateway(tmp_path, ready) as (address, runtime):
        with socket.create_connection(address, timeout=2) as client:
            body = b"x" * (MAX_REQUEST_BODY + 10)
            client.sendall((f"POST /auth/human HTTP/1.1\r\nHost: localhost\r\n"
                            f"Content-Length: {len(body)}\r\n\r\n").encode() + body)
            ready.set()
            response = bytearray()
            while chunk := client.recv(4096):
                response.extend(chunk)
            headers, payload = bytes(response).split(b"\r\n\r\n", 1)
            assert b" 413 " in headers
            assert json.loads(payload)["error"]["code"] == "PAYLOAD_TOO_LARGE"


def test_oversized_upload_preserves_http_rejection(tmp_path):
    with gateway(tmp_path) as (address, runtime):
        connection = http.client.HTTPConnection(*address, timeout=2)
        try:
            connection.request("POST", "/auth/human", b"x" * (MAX_REQUEST_BODY + 10),
                               {"Content-Type": "application/json"})
            response = connection.getresponse()
            assert response.status == 413
            assert json.loads(response.read())["error"]["code"] == "PAYLOAD_TOO_LARGE"
        finally:
            connection.close()


@pytest.mark.parametrize("length,prefix", [(MAX_REQUEST_BODY + 1, b""),
                                          (MAX_REQUEST_BODY + 1, b"{"),
                                          (10**18, b"{" * 8192)])
def test_partial_and_huge_upload_rejected_without_wait_or_mutation(tmp_path, length, prefix):
    finished = threading.Event()
    with gateway(tmp_path, finished=finished) as (address, runtime):
        # No body completion, EOF or read timeout is supplied by the client.
        # The actual handler must finish before the client sends another byte.
        with socket.create_connection(address, timeout=2) as client:
            client.sendall((f"POST /play/action HTTP/1.1\r\nHost: localhost\r\n"
                            f"Content-Length: {length}\r\n\r\n").encode() + prefix)
            assert finished.wait(1), "oversized rejection waited for more upload data"
            response = http.client.HTTPResponse(client)
            response.begin()
            assert response.status == 413
            assert response.getheader("Connection") == "close"
            assert json.loads(response.read())["error"]["code"] == "PAYLOAD_TOO_LARGE"
            assert runtime.sessions == {}
            assert runtime.router is None


def test_client_half_closed_upload_receives_rejection(tmp_path):
    with gateway(tmp_path) as (address, runtime):
        with socket.create_connection(address, timeout=2) as client:
            client.sendall((f"POST /play/action HTTP/1.1\r\nHost: localhost\r\n"
                            f"Content-Length: {MAX_REQUEST_BODY + 1}\r\n\r\n").encode())
            client.shutdown(socket.SHUT_WR)
            response = http.client.HTTPResponse(client)
            response.begin()
            assert response.status == 413
            assert json.loads(response.read())["error"]["code"] == "PAYLOAD_TOO_LARGE"


def test_persistent_slow_upload_cannot_extend_rejection_cleanup(tmp_path):
    finished = threading.Event()
    stop_upload = threading.Event()
    sent = threading.Event()
    with gateway(tmp_path, finished=finished) as (address, runtime):
        with socket.create_connection(address, timeout=2) as client:
            client.sendall(("POST /play/action HTTP/1.1\r\nHost: localhost\r\n"
                            "Content-Length: 1000000000000000000\r\n\r\n").encode())

            def trickle():
                try:
                    while not stop_upload.is_set():
                        client.sendall(b"x")
                        sent.set()
                        # Keep input arriving below the byte cap. Cleanup must
                        # use an overall deadline, not a renewed read timeout.
                        stop_upload.wait(0.01)
                except OSError:
                    pass  # Closing a rejected persistent upload is expected.

            uploader = threading.Thread(target=trickle, daemon=True)
            uploader.start()
            try:
                assert sent.wait(1), "persistent uploader never sent a byte"
                response = http.client.HTTPResponse(client)
                response.begin()
                assert response.status == 413
                assert json.loads(response.read())["error"]["code"] == "PAYLOAD_TOO_LARGE"
                assert finished.wait(1), "persistent upload extended rejection cleanup"
                assert runtime.sessions == {}
                assert runtime.router is None
            finally:
                stop_upload.set()
                uploader.join(timeout=2)
                assert not uploader.is_alive(), "test uploader did not terminate"


@pytest.mark.parametrize("payload,expected,code", [
    (b"{}", 401, "NOT_AUTHORIZED"),
    (b"{", 400, "INVALID_REQUEST"),
    (b"[]", 400, "INVALID_REQUEST"),
    (b"{\"x\":\"" + b"x" * (MAX_REQUEST_BODY - 8) + b"\"}", 401, "NOT_AUTHORIZED"),
], ids=["auth-denied", "invalid-json", "non-object", "exact-cap-auth-denied"])
def test_under_cap_controls_preserve_auth_and_json_validation(tmp_path, payload, expected, code):
    with gateway(tmp_path) as (address, runtime):
        connection = http.client.HTTPConnection(*address, timeout=2)
        try:
            connection.request("POST", "/play/action", payload)
            response = connection.getresponse()
            assert response.status == expected
            assert json.loads(response.read())["error"]["code"] == code
            assert runtime.sessions == {}
            assert runtime.router is None
        finally:
            connection.close()
