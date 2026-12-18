"""Guard the derived Chamber summary without running a live world."""
import json
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[1]


def load():
    from scripts.chamber_summary import MATRIX, summary

    return json.loads((ROOT / MATRIX).read_text()), summary


def test_published_counts_owners_and_target_match_the_matrix():
    matrix, summary = load()
    published = json.loads((ROOT / "spec-compat.json").read_text())["hosted_runtime"]["chamber_suite"]
    assert published == {**published, **summary(matrix)}


def test_pending_is_not_counted_as_evidence():
    matrix, summary = load()
    row = next(c for c in matrix["cases"] if c["status"] == "pass")
    previous = summary(matrix)
    row.update(status="pending", test=None)
    result = summary(matrix)
    assert result["pass"] == previous["pass"] - 1
    assert result["pending"] == previous["pending"] + 1


@pytest.mark.parametrize("problem", ["duplicate", "unknown", "owner", "reason", "file", "target"])
def test_incomplete_or_ambiguous_evidence_is_rejected(problem):
    matrix, summary = load()
    rows = matrix["cases"]
    if problem == "duplicate":
        rows[-1] = rows[0]
    elif problem == "unknown":
        rows[0]["status"] = "unknown"
    elif problem in {"owner", "reason"}:
        next(c for c in rows if c["status"] == "skip")[problem] = " "
    elif problem == "file":
        rows[0]["test"] = "missing.test.ts"
    else:
        matrix["target"] = "production"
    with pytest.raises(ValueError):
        summary(matrix)
