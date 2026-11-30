"""Deterministic resource bounds for the actual rejected-upload cleanup helper.

These synthetic socket controls complement, not replace, real loopback transport
and unchanged legacy integration tests in test_http_oversized_transport.py.
"""
from __future__ import annotations

import errno
import io
import socket
from types import SimpleNamespace

import pytest

import noema.gateway.http_server as gateway


class CleanupSocket:
    def __init__(self, *, read_seconds=0, error=None, timeout=None):
        self.now = 0.0
        self.read_seconds = read_seconds
        self.error = error
        self.timeout = timeout
        self.original_timeout = timeout
        self.shutdowns = []
        self.requests = []
        self.timeouts = []
        self.discarded = 0
        self.flushed = False

    def gettimeout(self):
        return self.timeout

    def settimeout(self, value):
        self.timeouts.append(value)
        self.timeout = value

    def shutdown(self, how):
        assert self.flushed, "response must be flushed before half-close"
        self.shutdowns.append(how)
        if self.error == "shutdown":
            raise OSError(errno.ENOTCONN, "peer already disconnected")

    def recv(self, size):
        assert self.shutdowns == [socket.SHUT_WR]
        assert 0 < self.timeout <= 0.25
        self.requests.append(size)
        self.now += self.read_seconds
        if self.error == "timeout":
            raise TimeoutError("silent peer")
        if self.error == "reset":
            raise ConnectionResetError("peer reset")
        if self.error == "eof":
            return b""
        self.discarded += size
        return b"x" * size


def run_cleanup(connection, monkeypatch):
    class Writer(io.BytesIO):
        def flush(self):
            connection.flushed = True
            return super().flush()

    monkeypatch.setattr(gateway.time, "monotonic", lambda: connection.now)
    handler = object.__new__(gateway.make_handler(SimpleNamespace()))
    handler.connection = connection
    handler.wfile = Writer()
    handler._finish_rejected_upload()
    assert connection.timeout == connection.original_timeout
    assert connection.shutdowns == [socket.SHUT_WR]


def test_continuous_ready_upload_stops_at_fixed_byte_budget(monkeypatch):
    connection = CleanupSocket(timeout=0.7)
    run_cleanup(connection, monkeypatch)
    assert connection.discarded == 1024 * 1024
    assert len(connection.requests) == 16
    assert max(connection.requests) == 65536


def test_trickling_upload_cannot_extend_absolute_deadline(monkeypatch):
    connection = CleanupSocket(read_seconds=0.1)
    run_cleanup(connection, monkeypatch)
    assert len(connection.requests) == 3
    assert connection.discarded < 1024 * 1024
    assert connection.timeouts[:-1] == pytest.approx([0.25, 0.15, 0.05])


@pytest.mark.parametrize("error", ["timeout", "reset", "eof", "shutdown"])
def test_cleanup_ends_on_peer_or_timeout_and_restores_socket(monkeypatch, error):
    connection = CleanupSocket(error=error, timeout=1.5)
    run_cleanup(connection, monkeypatch)
    assert connection.discarded == 0
    assert len(connection.requests) == (0 if error == "shutdown" else 1)
