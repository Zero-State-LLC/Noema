"""Check declared isolated cases against the same JUnit file the Worker job produces."""
import json
from pathlib import Path
import subprocess
import sys
from xml.etree import ElementTree as ET

import pytest

from scripts import chamber_summary as chamber


def inputs():
    matrix = json.loads((chamber.ROOT / chamber.MATRIX).read_text())
    root = ET.Element("testsuites")
    suite = ET.SubElement(root, "testsuite")
    for row in matrix["cases"]:
        if row["status"] == "pass":
            ET.SubElement(suite, "testcase", {
                "classname": "test/conformance/" + row["test"],
                "name": row["id"] + " > behavioral result",
            })
    return matrix, root


def test_distinct_examples_share_a_case_and_support_checks_do_not_count():
    matrix, root = inputs()
    suite = root[0]
    first = suite[0]
    ET.SubElement(suite, "testcase", classname=first.get("classname"), name="C01 > another example")
    ET.SubElement(suite, "testcase", classname=first.get("classname"), name="setup")
    outside = ET.SubElement(suite, "testcase", classname="test/other.test.ts", name="C01 > unrelated")
    ET.SubElement(outside, "skipped")
    passed = chamber.reconcile(matrix, root)
    assert set(passed) == {row["id"] for row in matrix["cases"] if row["status"] == "pass"}
    assert passed["C01"] == ["C01 > another example", "C01 > behavioral result"]


@pytest.mark.parametrize("defect", [
    "empty", "missing", "wrong file", "duplicate", "blank", "unknown", "unclaimed",
    "failure", "error", "skipped", "failed setup", "pending claim",
])
def test_refuse_inconsistent_report(defect):
    matrix, root = inputs()
    suite = root[0]
    case = suite[0]
    if defect == "empty":
        suite.clear()
    elif defect == "missing":
        suite.remove(case)
    elif defect == "wrong file":
        case.set("classname", "test/conformance/wrong.test.ts")
    elif defect == "duplicate":
        ET.SubElement(suite, "testcase", **case.attrib)
    elif defect == "blank":
        ET.SubElement(suite, "testcase", classname=case.get("classname"), name="  ")
    elif defect == "unknown":
        ET.SubElement(suite, "testcase", classname=case.get("classname"), name="C27 > unexpected")
    elif defect == "unclaimed":
        excluded = next(row["id"] for row in matrix["cases"] if row["status"] == "skip")
        ET.SubElement(suite, "testcase", classname=case.get("classname"), name=excluded + " > stale")
    elif defect == "failed setup":
        setup = ET.SubElement(suite, "testcase", classname=case.get("classname"), name="setup")
        ET.SubElement(setup, "failure")
    elif defect == "pending claim":
        matrix["cases"][0].update(status="pending", test=None)
    else:
        ET.SubElement(case, defect)
    with pytest.raises(ValueError):
        chamber.reconcile(matrix, root)


def test_pending_is_not_reported_as_a_pass():
    matrix, root = inputs()
    matrix["cases"][0].update(status="pending", test=None)
    root[0].remove(root[0][0])
    passed = chamber.reconcile(matrix, root)
    assert "C01" not in passed
    assert len(passed) == chamber.summary(matrix)["pass"]


def test_skip_rationales_are_generated_with_the_owners():
    matrix, _ = inputs()
    before = chamber.summary(matrix)
    row = next(item for item in matrix["cases"] if item["status"] == "skip")
    row["reason"] = "Reviewed for a different operational boundary."
    after = chamber.summary(matrix)
    assert after["skip_owners"] == before["skip_owners"]
    assert after["skip_reasons"] == {**before["skip_reasons"], row["id"]: row["reason"]}
    assert after != before


def test_report_cli_is_read_only_and_rejects_missing_results(tmp_path):
    _, root = inputs()
    report = tmp_path / "worker.xml"
    script = [sys.executable, str(Path(chamber.__file__)), "--junit", str(report)]
    ET.ElementTree(root).write(report, encoding="utf-8")
    valid = subprocess.run(script, text=True, capture_output=True, cwd=tmp_path)
    assert valid.returncode == 0, valid.stderr
    assert "OBSERVED" in valid.stdout and "behavioral" in valid.stdout
    root[0].remove(root[0][0])
    ET.ElementTree(root).write(report, encoding="utf-8")
    invalid = subprocess.run(script, text=True, capture_output=True, cwd=tmp_path)
    assert invalid.returncode != 0 and "C01" in invalid.stderr
    conflict = subprocess.run([*script, "--write"], capture_output=True, cwd=tmp_path)
    assert conflict.returncode == 2


def test_worker_job_checks_the_same_report_after_the_skip_check():
    workflow = (chamber.ROOT / ".github/workflows/ci.yml").read_text()
    worker = workflow.split("\n  worker:\n", 1)[1].split("\n  command_receipts:", 1)[0]
    report = '"$RUNNER_TEMP/vitest-junit.xml"'
    skips = "run: python3 ../../scripts/check_expected_skips.py worker " + report
    claims = "run: python3 ../../scripts/chamber_summary.py --junit " + report
    assert worker.count(claims) == 1
    assert worker.index(skips) < worker.index(claims) < worker.index("run: npm run typecheck")
