"""Derive only hosted_runtime.chamber_suite metadata from the isolated Worker matrix."""
import argparse
import json
from collections import Counter
from pathlib import Path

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
    for row in rows:
        if row["status"] == "skip":
            if not all(str(row.get(key) or "").strip() for key in ("owner", "reason")):
                raise ValueError(f"{row['id']} lacks a skip owner or rationale")
            owners[row["id"]] = row["owner"]
        elif row["status"] == "pass":
            name = row.get("test") or ""
            if (Path(name).name != name or not name.endswith(".test.ts")
                    or not (ROOT / MATRIX).with_name(name).is_file()):
                raise ValueError(f"{row['id']} lacks its behavioral test file")
    return {
        "matrix": MATRIX, "target": matrix["target"],
        "pass": counts["pass"], "skip": counts["skip"], "pending": counts["pending"],
        "skip_ids": list(owners), "skip_owners": owners,
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--write", action="store_true")
    args = parser.parse_args()
    path = ROOT / "spec-compat.json"
    manifest = json.loads(path.read_text())
    published = manifest["hosted_runtime"]["chamber_suite"]
    derived = summary(json.loads((ROOT / MATRIX).read_text()))
    if published != {**published, **derived}:
        if not args.write:
            raise SystemExit("Stale chamber_suite. Review the matrix and run with --write.")
        published.update(derived)
        path.write_text(json.dumps(manifest, indent=2, ensure_ascii=False) + "\n")


if __name__ == "__main__":
    main()
