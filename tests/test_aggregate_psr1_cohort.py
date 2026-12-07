"""Tests for scripts/aggregate_psr1_cohort.py schema alignment with Noema-Specs (#422, ADR-0009)."""

from __future__ import annotations

import importlib.util
import json
import subprocess
import sys
from pathlib import Path
from typing import Any

import pytest

from specs_checkout import require_specs

ROOT = Path(__file__).resolve().parents[1]
AGGREGATOR_PATH = ROOT / "scripts" / "aggregate_psr1_cohort.py"


def _load_module(name: str, path: Path):
    spec = importlib.util.spec_from_file_location(name, path)
    assert spec is not None and spec.loader is not None
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def _specs_path(*parts: str) -> Path:
    candidates = [
        ROOT.parent / "Noema-Specs" / Path(*parts),
        ROOT.parents[1] / "Noema-Specs" / Path(*parts),
        Path("/home/scrimshawlife/Noema-Specs") / Path(*parts),
    ]
    return next((p for p in candidates if p.exists()), candidates[0])


def _valid_cohort_records() -> list[dict[str, Any]]:
    return [
        {
            "controller_id": "ctrl-fp-1",
            "operator_tier": "first-party",
            "integration_style": "official-client",
            "actions_completed": 20,
            "start_cycle": 100,
            "end_cycle": 124,
            "protocol_regressions": 0,
        },
        {
            "controller_id": "ctrl-fp-2",
            "operator_tier": "first-party",
            "integration_style": "official-client",
            "actions_completed": 22,
            "start_cycle": 100,
            "end_cycle": 124,
            "protocol_regressions": 0,
        },
        {
            "controller_id": "ctrl-fp-3",
            "operator_tier": "first-party",
            "integration_style": "official-client",
            "actions_completed": 21,
            "start_cycle": 101,
            "end_cycle": 124,
            "protocol_regressions": 0,
        },
        {
            "controller_id": "ctrl-fp-4",
            "operator_tier": "first-party",
            "integration_style": "official-client",
            "actions_completed": 23,
            "start_cycle": 100,
            "end_cycle": 124,
            "protocol_regressions": 0,
        },
        {
            "controller_id": "ctrl-t2-1",
            "operator_tier": "tier-2",
            "integration_style": "framework-adapter",
            "actions_completed": 20,
            "start_cycle": 100,
            "end_cycle": 124,
            "protocol_regressions": 0,
        },
        {
            "controller_id": "ctrl-t3-1",
            "operator_tier": "tier-3",
            "operator_id": "ext-op-alpha",
            "integration_style": "custom-http-ws",
            "actions_completed": 25,
            "start_cycle": 100,
            "end_cycle": 124,
            "protocol_regressions": 0,
        },
    ]


def test_aggregate_cohort_emits_locked_contract_schema() -> None:
    mod = _load_module("aggregate_psr1_cohort", AGGREGATOR_PATH)
    summary = mod.aggregate_cohort(
        _valid_cohort_records(),
        worker_version_id="ef774dbb-3b51-4ed2-b62f-b6946c81bf67",
        world_id="world.perihelion-reach-3",
    )

    assert summary["receipt_type"] == "psr1_cohort_summary"
    assert summary["world_id"] == "world.perihelion-reach-3"
    assert summary["worker_version_id"] == "ef774dbb-3b51-4ed2-b62f-b6946c81bf67"
    assert isinstance(summary["recorded_at"], str) and summary["recorded_at"].endswith("Z")

    # Locked contract keys and types
    assert summary["total_controllers"] == 6
    assert summary["non_first_party_controllers"] == 2
    assert summary["non_first_party_styles"] == ["custom-http-ws", "framework-adapter"]
    assert summary["tier3_operators"] == 1
    assert summary["delta_cycle"] == 24
    assert summary["min_actions_per_player"] == 20
    assert summary["total_actions"] == 131
    assert summary["protocol_regressions"] == 0

    # Drifted legacy keys must not be emitted
    for legacy_key in (
        "controller_count",
        "non_first_party_count",
        "tier3_operator_count",
        "integration_styles",
    ):
        assert legacy_key not in summary


def test_aggregate_cohort_deduplicates_tier3_operator_id_and_supports_collector_aliases() -> None:
    mod = _load_module("aggregate_psr1_cohort", AGGREGATOR_PATH)
    records = [
        {
            "controller_id": "c1",
            "operator_class": "tier-3",
            "operator_id": "shared-ext-op",
            "integration_path": "framework-adapter",
            "total_actions": 20,
            "start_cycle": 10,
            "end_cycle": 34,
        },
        {
            "controller_id": "c2",
            "operator_class": "tier-3",
            "operator_id": "shared-ext-op",
            "integration_path": "custom-http-ws",
            "total_actions": 25,
            "start_cycle": 10,
            "end_cycle": 34,
        },
    ]
    summary = mod.aggregate_cohort(records, worker_version_id="v1", world_id="world.test")
    assert summary["total_controllers"] == 2
    assert summary["non_first_party_controllers"] == 2
    assert summary["tier3_operators"] == 1
    assert summary["non_first_party_styles"] == ["custom-http-ws", "framework-adapter"]
    assert summary["min_actions_per_player"] == 20
    assert summary["total_actions"] == 45
    assert summary["delta_cycle"] == 24


def test_aggregate_cohort_ignores_null_or_non_string_identities() -> None:
    mod = _load_module("aggregate_psr1_cohort", AGGREGATOR_PATH)
    records = [
        {
            "controller_id": None,
            "operator_tier": "tier-3",
            "operator_id": None,
            "integration_style": "custom-http-ws",
            "actions_completed": 50,
            "start_cycle": 1,
            "end_cycle": 50,
        },
        {
            "controller_id": "   ",
            "operator_tier": "tier-2",
            "integration_style": "framework-adapter",
            "actions_completed": 30,
        },
        {
            "controller_id": 12345,
            "operator_tier": "tier-3",
            "integration_style": "custom-http-ws",
            "actions_completed": 30,
        },
        {
            "controller_id": "ctrl-t3-a",
            "operator_tier": "tier-3",
            "operator_id": None,
            "integration_style": "custom-http-ws",
            "actions_completed": 20,
            "start_cycle": 100,
            "end_cycle": 124,
        },
        {
            "controller_id": "ctrl-t3-b",
            "operator_tier": "tier-3",
            "operator_id": None,
            "integration_style": "framework-adapter",
            "actions_completed": 25,
            "start_cycle": 100,
            "end_cycle": 124,
        },
    ]
    summary = mod.aggregate_cohort(records, worker_version_id="v1", world_id="world.test")
    assert summary["total_controllers"] == 2
    assert summary["non_first_party_controllers"] == 2
    assert summary["tier3_operators"] == 2
    assert summary["non_first_party_styles"] == ["custom-http-ws", "framework-adapter"]
    assert summary["total_actions"] == 45
    assert summary["min_actions_per_player"] == 20
    assert summary["delta_cycle"] == 24


def test_aggregate_cohort_cli_outputs_valid_json(tmp_path: Path, capsys: pytest.CaptureFixture[str]) -> None:
    mod = _load_module("aggregate_psr1_cohort", AGGREGATOR_PATH)
    input_file = tmp_path / "cohort_records.json"
    input_file.write_text(json.dumps(_valid_cohort_records()), encoding="utf-8")

    rc = mod.main(
        [
            str(input_file),
            "--worker-version-id",
            "ef774dbb-3b51-4ed2-b62f-b6946c81bf67",
            "--world-id",
            "world.perihelion-reach-3",
        ]
    )
    assert rc == 0
    payload = json.loads(capsys.readouterr().out)
    assert payload["total_controllers"] == 6
    assert payload["non_first_party_controllers"] == 2
    assert payload["tier3_operators"] == 1
    assert payload["non_first_party_styles"] == ["custom-http-ws", "framework-adapter"]


def test_aggregate_cohort_passes_specs_validate_psr1_cohort_summary() -> None:
    validator_path = _specs_path("tools", "validate_locked_contracts.py")
    require_specs(validator_path, "Noema-Specs validate_locked_contracts.py")

    agg_mod = _load_module("aggregate_psr1_cohort", AGGREGATOR_PATH)
    specs_mod = _load_module("validate_locked_contracts", validator_path)

    summary = agg_mod.aggregate_cohort(
        _valid_cohort_records(),
        worker_version_id="ef774dbb-3b51-4ed2-b62f-b6946c81bf67",
        world_id="world.perihelion-reach-3",
    )
    assert specs_mod.validate_psr1_cohort_summary(summary) == []


@pytest.mark.parametrize(
    ("mutation_name", "mutate", "expected_error_fragment"),
    [
        (
            "too_few_controllers",
            lambda rows: rows[:5],
            "total_controllers must be >= 6",
        ),
        (
            "too_few_non_first_party",
            lambda rows: [
                {**r, "operator_tier": "first-party"} if r["controller_id"] == "ctrl-t2-1" else r
                for r in rows
            ],
            "non_first_party_controllers must be >= 2",
        ),
        (
            "missing_custom_http_ws_style",
            lambda rows: [
                {**r, "integration_style": "official-client"} if r["controller_id"] == "ctrl-t3-1" else r
                for r in rows
            ],
            "non_first_party_styles must include both 'framework-adapter' and 'custom-http-ws'",
        ),
        (
            "missing_tier3_operator",
            lambda rows: [
                {**r, "operator_tier": "tier-2"} if r["operator_tier"] == "tier-3" else r
                for r in rows
            ],
            "tier3_operators must be >= 1",
        ),
        (
            "insufficient_delta_cycle",
            lambda rows: [{**r, "start_cycle": 100, "end_cycle": 120} for r in rows],
            "delta_cycle must be >= 24",
        ),
        (
            "insufficient_min_actions",
            lambda rows: [
                {**r, "actions_completed": 19} if r["controller_id"] == "ctrl-fp-1" else r
                for r in rows
            ],
            "min_actions_per_player must be >= 20",
        ),
        (
            "protocol_regression_nonzero",
            lambda rows: [
                {**r, "protocol_regressions": 1} if r["controller_id"] == "ctrl-t3-1" else r
                for r in rows
            ],
            "protocol_regressions must be 0",
        ),
        (
            "empty_records",
            lambda _rows: [],
            "total_controllers must be >= 6",
        ),
    ],
)
def test_aggregate_cohort_fail_closed_against_specs_validator(
    mutation_name: str,
    mutate,
    expected_error_fragment: str,
) -> None:
    validator_path = _specs_path("tools", "validate_locked_contracts.py")
    require_specs(validator_path, "Noema-Specs validate_locked_contracts.py")

    agg_mod = _load_module("aggregate_psr1_cohort", AGGREGATOR_PATH)
    specs_mod = _load_module("validate_locked_contracts", validator_path)

    mutated = mutate(_valid_cohort_records())
    summary = agg_mod.aggregate_cohort(
        mutated,
        worker_version_id="ef774dbb-3b51-4ed2-b62f-b6946c81bf67",
        world_id="world.perihelion-reach-3",
    )
    errs = specs_mod.validate_psr1_cohort_summary(summary)
    assert any(expected_error_fragment in e for e in errs), (mutation_name, errs)


def test_first_party_framework_adapter_does_not_satisfy_non_first_party_styles() -> None:
    validator_path = _specs_path("tools", "validate_locked_contracts.py")
    require_specs(validator_path, "Noema-Specs validate_locked_contracts.py")

    agg_mod = _load_module("aggregate_psr1_cohort", AGGREGATOR_PATH)
    specs_mod = _load_module("validate_locked_contracts", validator_path)

    records = [
        {**r, "integration_style": "framework-adapter"}
        if r["controller_id"] == "ctrl-fp-1"
        else ({**r, "integration_style": "custom-http-ws"} if r["controller_id"] == "ctrl-t2-1" else r)
        for r in _valid_cohort_records()
    ]
    summary = agg_mod.aggregate_cohort(
        records,
        worker_version_id="ef774dbb-3b51-4ed2-b62f-b6946c81bf67",
        world_id="world.perihelion-reach-3",
    )
    assert summary["non_first_party_controllers"] == 2
    assert summary["non_first_party_styles"] == ["custom-http-ws"]
    errs = specs_mod.validate_psr1_cohort_summary(summary)
    assert any(
        "non_first_party_styles must include both 'framework-adapter' and 'custom-http-ws'" in e
        for e in errs
    ), errs


def test_check_psr1_readiness_cli_end_to_end(tmp_path: Path) -> None:
    readiness_script = _specs_path("tools", "check_psr1_readiness.py")
    require_specs(readiness_script, "Noema-Specs check_psr1_readiness.py")

    input_file = tmp_path / "cohort_records.json"
    input_file.write_text(json.dumps(_valid_cohort_records()), encoding="utf-8")

    agg_proc = subprocess.run(
        [
            sys.executable,
            str(AGGREGATOR_PATH),
            str(input_file),
            "--worker-version-id",
            "ef774dbb-3b51-4ed2-b62f-b6946c81bf67",
            "--world-id",
            "world.perihelion-reach-3",
        ],
        capture_output=True,
        text=True,
        check=True,
    )
    cohort_file = tmp_path / "psr1_cohort_summary.json"
    cohort_file.write_text(agg_proc.stdout, encoding="utf-8")

    check_proc = subprocess.run(
        [sys.executable, str(readiness_script), "--cohort", str(cohort_file)],
        capture_output=True,
        text=True,
    )
    assert check_proc.returncode == 0, check_proc.stdout + check_proc.stderr
    assert "[PASS] #422 (cohort): schema-valid receipt" in check_proc.stdout
