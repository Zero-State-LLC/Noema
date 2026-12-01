"""Guard the command receipt wrapper against being overwritten by another migration.

20261130030000_noema_command_settlement.sql renames the 12-argument
noema_commit_canonical_settlement to *_internal and installs a receipt wrapper
under the original name. Any other CREATE OR REPLACE of that 12-argument
function silently replaces the wrapper:

* a file that sorts before the wrapper is applied out of order on a database
  that already has the wrapper (`supabase db push --include-all`), or
* a file that sorts after the wrapper and does not delegate to *_internal.

A pre-wrapper definition is acceptable only when it is proven applied before the
wrapper on every database; record that evidence when adding it to
PRE_RECEIPT_DEFINITIONS. Static check only. It does not touch any database.
"""

from __future__ import annotations

import re
from pathlib import Path

MIGRATIONS = Path(__file__).resolve().parents[1] / "supabase" / "migrations"
WRAPPER = "20261130030000_noema_command_settlement.sql"
# Definitions that existed before the wrapper and that the wrapper migration renames.
PRE_RECEIPT_DEFINITIONS = frozenset({
    "20260813233000_noema_atomic_canonical_settlement.sql",
    # #989 (main d73d82a, 2026-12-01) landed before the wrapper existed on main, and the
    # wrapper is unreleased, so no database can hold the wrapper without this body first.
    # The wrapper migration renames this definition to *_internal. Hosted apply order must
    # stay 20261129010000 then 20261130030000 (see docs/COMMAND-RECEIPT-ROLLOUT.md).
    "20261129010000_noema_settlement_replay_binding.sql",
})

_DEFINES = re.compile(
    r"CREATE\s+(?:OR\s+REPLACE\s+)?FUNCTION\s+(?:public\.)?noema_commit_canonical_settlement\s*\(",
    re.IGNORECASE,
)
_DELEGATES = re.compile(r"noema_commit_canonical_settlement_internal\s*\(", re.IGNORECASE)


def _strip_comments(text: str) -> str:
    return re.sub(r"--[^\n]*", "", text)


def order_violations(directory: Path) -> list[str]:
    files = sorted(p.name for p in directory.glob("*.sql"))
    if WRAPPER not in files:
        return []
    problems = []
    for name in files:
        if name == WRAPPER:
            continue
        body = _strip_comments((directory / name).read_text())
        if not _DEFINES.search(body):
            continue
        if name < WRAPPER:
            if name not in PRE_RECEIPT_DEFINITIONS:
                problems.append(
                    f"{name} redefines noema_commit_canonical_settlement and sorts before {WRAPPER}; "
                    "applied after the wrapper it would replace it. Rewrite it against "
                    "noema_commit_canonical_settlement_internal and renumber it after the wrapper."
                )
        elif not _DELEGATES.search(body):
            problems.append(
                f"{name} redefines noema_commit_canonical_settlement after {WRAPPER} without delegating to "
                "noema_commit_canonical_settlement_internal; it would drop the command receipt wrapper."
            )
    return problems


def test_repository_migrations_keep_the_receipt_wrapper():
    assert order_violations(MIGRATIONS) == []


def test_guard_rejects_an_older_or_non_delegating_replacement(tmp_path: Path):
    replace = (
        "CREATE OR REPLACE FUNCTION public.noema_commit_canonical_settlement(\n"
        "  p_settlement_id TEXT) RETURNS JSONB LANGUAGE plpgsql AS $$ BEGIN RETURN NULL; END $$;\n"
    )
    (tmp_path / WRAPPER).write_text((MIGRATIONS / WRAPPER).read_text())
    for allowed in PRE_RECEIPT_DEFINITIONS:
        (tmp_path / allowed).write_text(replace)
    assert order_violations(tmp_path) == []

    (tmp_path / "20261129010000_example_replay_binding.sql").write_text(replace)
    (tmp_path / "20261201000000_example_later_replace.sql").write_text(replace)
    (tmp_path / "20261202000000_example_comment_only.sql").write_text(
        "-- CREATE OR REPLACE FUNCTION public.noema_commit_canonical_settlement( is documented here\nSELECT 1;\n"
    )
    (tmp_path / "20261203000000_example_delegating.sql").write_text(
        replace.replace("RETURN NULL", "RETURN public.noema_commit_canonical_settlement_internal(p_settlement_id)")
    )
    problems = order_violations(tmp_path)
    assert len(problems) == 2
    assert problems[0].startswith("20261129010000_example_replay_binding.sql")
    assert problems[1].startswith("20261201000000_example_later_replace.sql")
