# ruff: noqa: S101 (allow asserts in tests)
from pathlib import Path

import pytest
import yaml
from ena_deposition.config import MetadataMapping
from ena_deposition.create_sample import get_sample_attributes

DEFAULTS = Path(__file__).parent.parent / "config" / "defaults.yaml"


@pytest.fixture(scope="module")
def hospitalisation_mapping() -> dict[str, MetadataMapping]:
    with DEFAULTS.open(encoding="utf-8") as f:
        defaults = yaml.safe_load(f)
    return {"hospitalisation": MetadataMapping(**defaults["metadata_mapping"]["hospitalisation"])}


@pytest.mark.parametrize(
    ("host_health_state", "expected"),
    [
        ("Hospital care required", "true"),
        ("Hospitalized", "true"),
        ("hospitalised", "true"),
        ("  Hospitalised ", "true"),
        ("Not hospitalized", "false"),
        ("non-hospitalised", "false"),
        ("No hospitalisation", "false"),
        ("Outpatient", "false"),
        ("Hospital care not required", None),
        ("yes", None),
        ("no", None),
        ("unknown", None),
        ("Symptomatic", None),
        ("Asymptomatic", None),
        ("", None),
        ("   ", None),
    ],
)
def test_hospitalisation_from_host_health_state(
    hospitalisation_mapping, host_health_state, expected
):
    attributes = get_sample_attributes(
        hospitalisation_mapping, {"hostHealthState": host_health_state}
    )
    assert [a.value for a in attributes] == ([expected] if expected else [])


def test_hospitalisation_omitted_when_host_health_state_missing(hospitalisation_mapping):
    assert get_sample_attributes(hospitalisation_mapping, {}) == []
    assert get_sample_attributes(hospitalisation_mapping, {"hostHealthState": None}) == []


def test_match_without_false_args_never_emits_false():
    mapping = {"x": MetadataMapping(loculus_fields=["a"], function="match", args=["yes"])}
    assert [a.value for a in get_sample_attributes(mapping, {"a": "Yes"})] == ["true"]
    assert get_sample_attributes(mapping, {"a": "no"}) == []
