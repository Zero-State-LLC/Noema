"""Derive the isolated Chamber summary and reconcile its claims with Worker JUnit."""
import argparse
import json
import re
from collections import Counter
from pathlib import Path
from xml.etree import ElementTree as ET

ROOT = Path(__file__).resolve().parents[1]
MATRIX = "workers/noema/test/conformance/hosted-matrix.json"


def summary(matrix):
    rows = matrix["cases"]
    if matrix["target"] != "isolated" or [row["id"] for row in rows] != [
        f"C{i:02}" for i in range(1, 27)
    ]:
        raise ValueError("Expected isolated C01 through C26 exactly once, in order")
    counts = Counter(row["status"] for row in rows)
    if counts.keys() - {"pass", "pending", "skip"}:
        raise ValueError("Unknown conformance status")
    owners = {}
    reasons = {}
    for row in rows:
        if row["status"] == "skip":
            if not all(str(row.get(key) or "").strip() for key in ("owner", "reason")):
                raise ValueError(f"{row['id']} lacks a skip owner or rationale")
            owners[row["id"]] = row["owner"]
            reasons[row["id"]] = row["reason"]
        elif row["status"] == "pass":
            name = row.get("test") or ""
            if (Path(name).name != name or not name.endswith(".test.ts")
                    or not (ROOT / MATRIX).with_name(name).is_file()):
                raise ValueError(f"{row['id']} lacks its behavioral test file")
    return {
        "matrix": MATRIX, "target": matrix["target"],
        "pass": counts["pass"], "skip": counts["skip"], "pending": counts["pending"],
        "skip_ids": list(owners), "skip_owners": owners, "skip_reasons": reasons,
    }


def reconcile(matrix, report):
    """Collect distinct passing results for each declared behavioral case."""
    expected = {
        row["id"]: "test/conformance/" + row["test"]
        for row in matrix["cases"] if row["status"] == "pass"
    }
    passed = {key: [] for key in expected}
    seen = set()
    for case in report.iter("testcase"):
        source = case.get("classname", "")
        if not source.startswith("test/conformance/"):
            continue
        name = case.get("name", "")
        if not name.strip() or (source, name) in seen:
            raise ValueError("Missing or duplicate conformance test identity")
        seen.add((source, name))
        if any(case.find(tag) is not None for tag in ("failure", "error", "skipped")):
            raise ValueError(f"Conformance test did not pass in {source}")
        match = re.match(r"^C[0-9]+\b", name)
        if not match:  # Setup and matrix checks are not behavioral evidence.
            continue
        key = match[0]
        if key not in expected:
            raise ValueError(f"{key} has results without a declared behavioral pass")
        if source != expected[key]:
            raise ValueError(f"{key} result came from the wrong file")
        passed[key].append(name)
    missing = [key for key, names in passed.items() if not names]
    if missing:
        raise ValueError("Missing Worker results for " + ", ".join(missing))
    if not seen:
        raise ValueError("No isolated Worker results")
    return {key: sorted(names) for key, names in passed.items()}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument("--write", action="store_true")
    mode.add_argument("--junit", type=Path, help="Require executed evidence for declared passes")
    args = parser.parse_args()
    path = ROOT / "spec-compat.json"
    manifest = json.loads(path.read_text())
    published = manifest["hosted_runtime"]["chamber_suite"]
    matrix = json.loads((ROOT / MATRIX).read_text())
    derived = summary(matrix)
    if published != {**published, **derived}:
        if not args.write:
            raise SystemExit("Stale chamber_suite. Review the matrix and run with --write.")
        published.update(derived)
        path.write_text(json.dumps(manifest, indent=2, ensure_ascii=False) + "\n")
    if args.junit:
        try:
            passed = reconcile(matrix, ET.parse(args.junit).getroot())
        except (ValueError, ET.ParseError, OSError) as exc:
            raise SystemExit(f"Worker conformance report rejected. {exc}") from exc
        print(
            f"OBSERVED {sum(map(len, passed.values()))} behavioral tests across {len(passed)} cases, "
            f"{derived['skip']} declared exclusions, {derived['pending']} pending"
        )


if __name__ == "__main__":
    main()
