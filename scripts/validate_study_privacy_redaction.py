#!/usr/bin/env python3
"""Deterministic privacy-redaction validator for hosted STUDY evidence packs.

Implements Noema-Specs docs/STUDY-PRIVACY-REDACTION-SPEC.md (#362) and stays in
sync with `workers/noema/src/leak-patterns.ts` and `study-export-policy.ts`:
- Exit code 0: zero forbidden patterns detected.
- Exit code 1: one or more blocking privacy findings detected.
"""

from __future__ import annotations

import argparse
import json
import re
import sys
import unicodedata
from pathlib import Path
from typing import Any, Iterable

ALLOWED_EMAIL_DOMAINS = {"example.com", "users.noreply.github.com"}

SAFE_IN_WORLD_OWNER_ID_RE = re.compile(r"^(?:player|org)\.[A-Za-z0-9._-]+$")
UUID_RE = re.compile(
    r"\b[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}\b"
)

# Invisible format / bidi / zero-width chars matching `FORMAT_CHAR_SOURCE` in leak-patterns.ts
FORMAT_CHAR_RE = re.compile(
    r"[\u00AD\u034F\u115F\u1160\u17B4\u17B5\u180E\u200B-\u200F\u202A-\u202E\u2060-\u206F\u3164\uFEFF\uFFA0]+"
)

REDACTED_TOKEN_GUARD = r"(?!\[REDACTED\](?=$|[\s,;}\]" + r"'" + r"&]|\.(?=$|\s)))"
REDACTED_ASSIGN_UNQUOTED_GUARD = r"(?!\[REDACTED\](?=$|[\s\"',;}\]]))"
REDACTED_URL_GUARD = r"(?!\[REDACTED\](?=$|[\s&#\"']))"
BEARER_PROSE_STOPWORDS = (
    r"(?:of|to|and|the|a|an|for|in|is|was|who|with|on|at|as|or|but|that|has|had|will|can|may|by|from|it|he|she|they|we|you)"
)

EMAIL_RE = re.compile(r"\b[A-Za-z0-9._%+-]+@([A-Za-z0-9.-]+\.[A-Za-z]{2,})\b")

# Mirrors SECRET_PATTERN_DEFS in workers/noema/src/leak-patterns.ts
SECRET_VALUE_PATTERNS: tuple[re.Pattern[str], ...] = (
    re.compile(
        r"-----BEGIN [A-Z0-9 ]*PRIVATE KEY(?: BLOCK)?-----"
        r"(?:[\s\S]*?-----END [A-Z0-9 ]*PRIVATE KEY(?: BLOCK)?-----)?"
    ),
    re.compile(
        r"\b(?:[Aa][Uu][Tt][Hh][Oo][Rr][Ii][Zz][Aa][Tt][Ii][Oo][Nn]\s*:\s*)?"
        r"[Bb][Ee][Aa][Rr][Ee][Rr]\s+"
        + REDACTED_TOKEN_GUARD
        + r"(?!"
        + BEARER_PROSE_STOPWORDS
        + r"\b)(?:\[REDACTED\][A-Za-z0-9._~+/=-]+|(?=[A-Za-z0-9._~+/=-]*[0-9._~+/=-])[A-Za-z0-9._~+/=-]{2,}"
        + r"|(?=[A-Za-z]+[A-Z])(?=[A-Za-z]*[a-z])[A-Za-z]{8,}|[A-Z]{8,}|[A-Za-z0-9._~+/=-]{20,})"
    ),
    re.compile(
        r"\bAuthorization\s*:\s*(?:Basic|Bearer|Token)\s+"
        + REDACTED_TOKEN_GUARD
        + r"(?:\[REDACTED\][A-Za-z0-9._~+/=-]+|[A-Za-z0-9._~+/=-]+)",
        re.IGNORECASE,
    ),
    re.compile(
        r"\b(?:X-API-Key|X-Auth-Token|X-Noema-Admin-Token|X-Supabase-Api-Key|Set-Cookie|Cookie)\s*:\s*"
        + REDACTED_TOKEN_GUARD
        + r"(?:\[REDACTED\][^\s,;}\]\"']+|[^\s,;}\]\"']{4,})",
        re.IGNORECASE,
    ),
    re.compile(
        r"\b(?:[A-Za-z0-9_]*_)?(?:token_hash|connect_code|api[_-]?key|apikey|auth[_-]?token|access[_-]?token|"
        r"refresh[_-]?token|session[_-]?token|client[_-]?secret|admin[_-]?token|resume[_-]?token|bearer[_-]?token|"
        r"signing[_-]?secret|token[_-]?signing[_-]?secret|webhook[_-]?secret|private[_-]?key|service[_-]?role[_-]?key|"
        r"supabase_service_role_key|device[_-]?code(?!:/connect\b)|password|passwd|secret)\s*[:=]\s*"
        r"(?:(?!\"\[REDACTED\]\")\"[^\"\r\n]+\"|(?!'\[REDACTED\]')'[^'\r\n]+'|"
        + REDACTED_ASSIGN_UNQUOTED_GUARD
        + r"(?:[^\s\"',;}\[\]]+|\[REDACTED\]|\[(?!REDACTED\]))+)",
        re.IGNORECASE,
    ),
    re.compile(
        r"[?&](?:access[_-]?token|auth[_-]?token|refresh[_-]?token|session[_-]?token|admin[_-]?token|"
        r"resume[_-]?token|connect[_-]?code|client[_-]?secret|token|api[_-]?key|apikey|key|secret|"
        r"password|passwd|sig|signature|x-amz-signature|x-amz-security-token)="
        + REDACTED_URL_GUARD
        + r"(?:\[REDACTED\][^\s&#\"']+|[^\s&#\"']{4,})",
        re.IGNORECASE,
    ),
    re.compile(r"\b[a-z][a-z0-9+.-]*://[^\s/:@]+:[^\s/@]+@", re.IGNORECASE),
    re.compile(r"\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}(?:\.[A-Za-z0-9_-]*)?"),
    re.compile(
        r"\b(?:nma_[A-Za-z0-9._-]{6,}|noema_(?:(?:live|test|tok|token|secret|key|pat|api|sess|auth|adm|admin)"
        r"[_-][A-Za-z0-9._-]{4,}|(?=[A-Za-z0-9._-]*[0-9])[A-Za-z0-9._-]{8,}))",
        re.IGNORECASE,
    ),
    re.compile(r"\bnoema\.play\.token(?:[=:]\S+)?", re.IGNORECASE),
    re.compile(
        r"\bsk-(?:(?:proj|live|test|ant|svcacct|admin|org)[-_][A-Za-z0-9._-]{3,}|"
        r"(?=[A-Za-z0-9._-]*[0-9A-Z_])[A-Za-z0-9._-]{8,}|[A-Za-z0-9._-]{12,})"
    ),
    re.compile(
        r"\b(?:(?:sk|rk)_(?:(?:live|test)_[A-Za-z0-9._-]{6,}|(?=[A-Za-z0-9._-]*[0-9A-Z])[A-Za-z0-9._-]{8,})|"
        r"whsec_[A-Za-z0-9]{16,})"
    ),
    re.compile(
        r"\b(?:gh[pousr]_[A-Za-z0-9_]{8,}|github_pat_[A-Za-z0-9_]{8,}|"
        r"pat_(?:(?=[A-Za-z0-9._-]*[0-9A-Z])[A-Za-z0-9._-]{8,}|[A-Za-z0-9._-]{16,}))"
    ),
    re.compile(r"\bre_(?=[A-Za-z0-9_]*[A-Z0-9])[A-Za-z0-9_]{12,}"),
    re.compile(
        r"\b(?:sb_(?:(?:secret|publishable|anon|service)_[A-Za-z0-9._-]{6,}|"
        r"(?=[A-Za-z0-9._-]*[0-9A-Z])[A-Za-z0-9._-]{10,})|sbp_[A-Za-z0-9_]{8,})"
    ),
    re.compile(r"\b(?:AKIA|ASIA|ABIA|ACCA)[0-9A-Z]{16}\b"),
    re.compile(r"\bAIza[0-9A-Za-z_-]{35}\b"),
    re.compile(r"\bxox(?:b|p|a|r|s|o)-[A-Za-z0-9-]{10,}\b"),
    re.compile(
        r"\b(?:npm_[A-Za-z0-9]{20,}|pypi-[A-Za-z0-9_-]{20,}|hf_[A-Za-z0-9]{20,}|"
        r"gsk_[A-Za-z0-9]{20,}|pplx-[A-Za-z0-9]{20,}|SG\.[A-Za-z0-9_-]{16,}\.[A-Za-z0-9_-]{16,}|"
        r"SK[0-9a-f]{32}|(?:cfut|cfat)_[A-Za-z0-9_-]{16,}|glpat-[A-Za-z0-9_-]{16,}|"
        r"dop_v1_[a-f0-9]{32,})\b"
    ),
)

PRIVATE_INBOX_RE = re.compile(
    r'"(?:private_inbox|inbox_messages)"\s*:\s*(?!null\b|"\[REDACTED\]"|\[\])'
)

# Forbidden structured JSON keys synced with study-export-policy.ts & M6 zero-secret guards.
# Note: `world_seed` is intentionally omitted here because `reproducibility-bundle/1.0`
# requires a public campaign `world_seed` string per Noema-Specs schema.
FORBIDDEN_JSON_KEYS = {
    "access_token",
    "admin_token",
    "api_key",
    "apikey",
    "auth_header",
    "authorization",
    "bearer_token",
    "chain_of_thought",
    "client_secret",
    "cognition",
    "connect_code",
    "controller_prompt",
    "cookie",
    "credential",
    "credentials",
    "device_code",
    "direct_message_body",
    "hidden_prompt",
    "id_token",
    "inner_monologue",
    "jwt",
    "latent_activations",
    "monologue",
    "operator_email",
    "operator_owner_id",
    "owner_email",
    "passwd",
    "password",
    "private_cognition",
    "private_key",
    "prompt_text",
    "raw_email",
    "raw_owner_id",
    "refresh_token",
    "resume_token",
    "scratchpad",
    "secret",
    "service_role_key",
    "session_cookie",
    "session_token",
    "signing_secret",
    "supabase_owner_id",
    "supabase_service_role_key",
    "system_prompt",
    "token_hash",
    "user_email",
}

FORBIDDEN_JSON_KEY_RE = re.compile(
    r'"('
    + "|".join(sorted(re.escape(k) for k in FORBIDDEN_JSON_KEYS))
    + r')"\s*:\s*(?!null\b|"\[REDACTED\]"|"\[REDACTED_METADATA\]"|""|\[\]|\{\})',
    re.IGNORECASE,
)

TEXT_SUFFIXES = {".json", ".jsonl", ".ndjson", ".txt", ".md", ".csv", ".log", ".yaml", ".yml"}


def _strip_format_chars(text: str) -> str:
    stripped = FORMAT_CHAR_RE.sub("", text)
    return "".join(ch for ch in stripped if unicodedata.category(ch) != "Cf")


def _scan_views(text: str) -> tuple[str, ...]:
    if not text:
        return ()
    nfkc = unicodedata.normalize("NFKC", text)
    stripped = _strip_format_chars(nfkc)
    views = [text]
    if nfkc != text:
        views.append(nfkc)
    if stripped != nfkc:
        views.append(stripped)
    return tuple(views)


def _is_redacted_placeholder(value: Any) -> bool:
    if value is None:
        return True
    if value in ("", "[REDACTED]", "[REDACTED_METADATA]"):
        return True
    if isinstance(value, (list, dict)) and len(value) == 0:
        return True
    return False


def is_safe_in_world_owner_id(value: Any) -> bool:
    if not isinstance(value, str):
        return False
    if not SAFE_IN_WORLD_OWNER_ID_RE.match(value):
        return False
    if UUID_RE.search(value):
        return False
    return True


def _has_secret_value(text: str) -> bool:
    for view in _scan_views(text):
        for pat in SECRET_VALUE_PATTERNS:
            if pat.search(view):
                return True
    return False


def _has_disallowed_email(text: str) -> bool:
    for view in _scan_views(text):
        for match in EMAIL_RE.finditer(view):
            if match.group(1).lower() not in ALLOWED_EMAIL_DOMAINS:
                return True
    return False


def _scan_json_object(obj: Any, rel_path: str, lineno: int, findings: list[dict[str, object]]) -> None:
    def walk(node: Any, path: str) -> None:
        if isinstance(node, list):
            for idx, item in enumerate(node):
                walk(item, f"{path}[{idx}]")
            return
        if not isinstance(node, dict):
            return
        for key, val in node.items():
            if not isinstance(key, str):
                continue
            norm = key.strip().lower().replace("-", "_")
            child_path = f"{path}.{key}"
            if norm in ("private_inbox", "inbox_messages"):
                if not _is_redacted_placeholder(val):
                    findings.append(
                        {"rule": "private_inbox_content", "path": rel_path, "line": lineno, "field": child_path}
                    )
                continue
            if norm == "owner_id":
                if not _is_redacted_placeholder(val) and not is_safe_in_world_owner_id(val):
                    findings.append(
                        {"rule": "forbidden_private_field", "path": rel_path, "line": lineno, "field": child_path}
                    )
            elif norm in FORBIDDEN_JSON_KEYS:
                if not _is_redacted_placeholder(val):
                    findings.append(
                        {"rule": "forbidden_private_field", "path": rel_path, "line": lineno, "field": child_path}
                    )
            walk(val, child_path)

    walk(obj, "$")


def scan_text(text: str, rel_path: str) -> list[dict[str, object]]:
    findings: list[dict[str, object]] = []
    is_public_surface = any(tok in rel_path.lower() for tok in ("watch", "spectator", "public"))
    lower_rel = rel_path.lower()
    is_json_file = lower_rel.endswith(".json")
    is_jsonl_file = lower_rel.endswith((".jsonl", ".ndjson"))

    parsed_whole_json = False
    if is_json_file:
        try:
            parsed = json.loads(text)
            parsed_whole_json = True
            _scan_json_object(parsed, rel_path, 1, findings)
        except json.JSONDecodeError:
            parsed_whole_json = False

    # Check multi-line PEM private keys across the whole file as well as per-line.
    for lineno, line in enumerate(text.splitlines(), start=1):
        if _has_disallowed_email(line):
            findings.append({"rule": "raw_email", "path": rel_path, "line": lineno})

        if _has_secret_value(line):
            findings.append({"rule": "session_or_callback_token", "path": rel_path, "line": lineno})

        if is_jsonl_file:
            stripped_line = line.strip()
            if stripped_line:
                try:
                    parsed_line = json.loads(stripped_line)
                    _scan_json_object(parsed_line, rel_path, lineno, findings)
                except json.JSONDecodeError:
                    if PRIVATE_INBOX_RE.search(line):
                        findings.append({"rule": "private_inbox_content", "path": rel_path, "line": lineno})
                    if FORBIDDEN_JSON_KEY_RE.search(line):
                        findings.append({"rule": "forbidden_private_field", "path": rel_path, "line": lineno})
        elif not parsed_whole_json:
            if PRIVATE_INBOX_RE.search(line):
                findings.append({"rule": "private_inbox_content", "path": rel_path, "line": lineno})
            if FORBIDDEN_JSON_KEY_RE.search(line):
                findings.append({"rule": "forbidden_private_field", "path": rel_path, "line": lineno})

        if is_public_surface and UUID_RE.search(line):
            findings.append({"rule": "public_surface_internal_uuid", "path": rel_path, "line": lineno})

    return findings


def iter_pack_files(root: Path) -> Iterable[Path]:
    if root.is_file():
        yield root
        return
    for path in sorted(root.rglob("*")):
        if path.is_file() and path.suffix.lower() in TEXT_SUFFIXES:
            yield path


def validate_pack(root: Path) -> list[dict[str, object]]:
    findings: list[dict[str, object]] = []
    base = root.parent if root.is_file() else root
    for path in iter_pack_files(root):
        rel = path.relative_to(base).as_posix()
        text = path.read_text(encoding="utf-8", errors="replace")
        findings.extend(scan_text(text, rel))
    return findings


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Validate hosted STUDY evidence pack privacy redaction.")
    parser.add_argument("target", type=Path, help="Evidence pack directory or file to scan.")
    parser.add_argument("--json", action="store_true", help="Emit JSON report.")
    args = parser.parse_args(argv)

    if not args.target.exists():
        print(f"error: target does not exist: {args.target}", file=sys.stderr)
        return 2

    findings = validate_pack(args.target)
    if args.json:
        print(json.dumps({"ok": len(findings) == 0, "findings": findings}, indent=2))
    else:
        if findings:
            for item in findings:
                print(f"FAIL [{item['rule']}] {item['path']}:{item['line']}")
        else:
            print("OK: zero privacy redaction findings")
    return 0 if not findings else 1


if __name__ == "__main__":
    raise SystemExit(main())
