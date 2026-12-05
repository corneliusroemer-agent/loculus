"""Tests for the mapping of Loculus metadata to ENA sample attributes."""

# ruff: noqa: S101
from pathlib import Path

import pytest
import xmltodict
import yaml
from ena_deposition.config import MetadataMapping
from ena_deposition.create_sample import get_sample_attributes, strip_ontology_id
from ena_deposition.ena_builders import dataclass_to_xml
from ena_deposition.ena_types import SampleAttribute, SampleAttributes

defaults = yaml.safe_load(Path("config/defaults.yaml").read_text(encoding="utf-8"))
DEFAULT_MAPPING = {k: MetadataMapping(**v) for k, v in defaults["metadata_mapping"].items()}


def attributes_by_tag(
    metadata: dict[str, str], mapping=DEFAULT_MAPPING
) -> dict[str, SampleAttribute]:
    return {a.tag: a for a in get_sample_attributes(mapping, metadata)}


@pytest.mark.parametrize(
    ("value", "expected"),
    [
        ("Male [NCIT:C46109]", "Male"),
        ("Healthcare Setting [GENEPIO:0100201]", "Healthcare Setting"),
        ("Swab [GENEPIO:0100027]", "Swab"),
        ("Male", "Male"),
        ("Region [north]", "Region [north]"),
        ("[NCIT:C1] in the middle", "[NCIT:C1] in the middle"),
        ("Cough [HP:0012735], Fever [HP:0001945]", "Cough, Fever"),
        ("Blood [UBERON:0000178]; Swab [GENEPIO:0100027]", "Blood; Swab"),
        ("[NCIT:C46109]", ""),
    ],
)
def test_strip_ontology_id(value: str, expected: str):
    assert strip_ontology_id(value) == expected


def test_standard_names_have_ontology_ids_stripped_and_custom_names_do_not():
    attrs = attributes_by_tag(
        {
            "hostGender": "Female [NCIT:C46110]",
            "collectionDevice": "Swab [GENEPIO:0100027]",
            "authors": "Doe, J. [NCIT:C1]",
        }
    )
    assert attrs["host sex"].value == "Female"
    assert attrs["collection device"].value == "Swab"
    assert attrs["authors"].value == "Doe, J. [NCIT:C1]"


def test_value_that_is_only_an_ontology_id_falls_back_to_the_default():
    assert attributes_by_tag({"hostGender": "[NCIT:C46109]"})["host sex"].value == "not provided"


def test_host_age_has_units_years():
    attr = attributes_by_tag({"hostAge": "0.6"})["host age"]
    assert (attr.value, attr.units) == ("0.6", "years")


def test_type_exposure_comes_from_exposure_setting_not_exposure_event():
    attrs = attributes_by_tag(
        {"exposureEvent": "Mass Gathering", "exposureSetting": "Healthcare Setting"}
    )
    assert attrs["subject exposure"].value == "Mass Gathering"
    assert attrs["exposure event"].value == "Mass Gathering"
    assert attrs["type exposure"].value == "Healthcare Setting"


def test_hospitalisation_is_only_reported_when_host_health_state_is_known():
    assert "hospitalisation" not in attributes_by_tag({})
    assert "hospitalisation" not in attributes_by_tag({"hostHealthState": ""})
    assert (
        attributes_by_tag({"hostHealthState": "Hospital care required"})["hospitalisation"].value
        == "true"
    )
    assert (
        attributes_by_tag({"hostHealthState": "Asymptomatic"})["hospitalisation"].value == "false"
    )


def test_geographic_location_includes_site():
    attrs = attributes_by_tag(
        {
            "geoLocCountry": "Kenya",
            "geoLocAdmin1": "Kilifi",
            "geoLocCity": "Mtwapa",
            "geoLocSite": "Clinic 3",
        }
    )
    assert attrs["geographic location (region and locality)"].value == "Kilifi; Mtwapa; Clinic 3"


def test_isolation_source_merges_host_and_environmental_sources_without_duplicates():
    attrs = attributes_by_tag(
        {
            "anatomicalMaterial": "Blood [UBERON:0000178]",
            "bodyProduct": "Blood [UBERON:0000178]; Swab [GENEPIO:0100027]",
            "environmentalSite": "Wastewater treatment plant",
        }
    )
    assert attrs["isolation source"].value == "Blood; Swab; Wastewater treatment plant"
    assert attrs["isolation source host-associated"].value == "Blood; Blood; Swab"


def test_missing_and_empty_values_produce_no_attributes():
    attrs = attributes_by_tag({"cellLine": "", "serotype": None})  # type: ignore[dict-item]
    assert "cell line" not in attrs
    assert "serotype" not in attrs


def test_default_attributes_for_mandatory_checklist_fields_remain():
    attrs = attributes_by_tag({})
    for tag in ["collector name", "host subject id", "host sex", "host health state", "isolate"]:
        assert attrs[tag].value == "not provided"


def test_every_loculus_field_with_a_mapping_produces_a_unique_tag():
    all_fields = {f for m in DEFAULT_MAPPING.values() for f in m.loculus_fields}
    metadata = {f: f"value of {f}" for f in all_fields}
    attrs = get_sample_attributes(DEFAULT_MAPPING, metadata)
    tags = [a.tag for a in attrs]
    assert len(tags) == len(set(tags))
    assert all(a.value for a in attrs)


def test_sample_attributes_xml_has_units_and_escapes_special_characters():
    attrs = get_sample_attributes(
        DEFAULT_MAPPING,
        {"hostAge": "42", "authors": "AT&T <b>\"quoted\"</b> 'x'", "geoLocLatitude": "-1.5"},
    )
    xml = dataclass_to_xml(SampleAttributes(sample_attribute=attrs), root_name="SAMPLE_ATTRIBUTES")
    parsed = xmltodict.parse(xml)["SAMPLE_ATTRIBUTES"]["SAMPLE_ATTRIBUTE"]
    by_tag = {a["TAG"]: a for a in parsed}
    assert by_tag["host age"]["UNITS"] == "years"
    assert by_tag["geographic location (latitude)"]["UNITS"] == "DD"
    assert by_tag["authors"]["VALUE"] == "AT&T <b>\"quoted\"</b> 'x'"
    assert "UNITS" not in by_tag["authors"]


def test_custom_attributes_keep_the_loculus_value_verbatim():
    attrs = attributes_by_tag(
        {
            "hostRole": "Patient [OMRSE:00000030]",
            "lineage": "IIb B.1",
            "comment": "free text, with [brackets]",
            "authorAffiliations": "Lab A; Lab A; Lab B",
        }
    )
    assert attrs["host role"].value == "Patient [OMRSE:00000030]"
    assert attrs["lineage"].value == "IIb B.1"
    assert attrs["comment"].value == "free text, with [brackets]"
    assert attrs["author affiliations"].value == "Lab A; Lab B"


def test_ncbi_named_attributes_among_the_formerly_custom_ones():
    attrs = attributes_by_tag(
        {
            "presamplingActivity": "Antimicrobial pre-treatment [GENEPIO:0100537]",
            "passageMethod": "Enzymatic Detachment",
            "outbreak": "Outbreak 2024",
        }
    )
    assert attrs["presampling activity"].value == "Antimicrobial pre-treatment"
    assert attrs["passage method"].value == "Enzymatic Detachment"
    assert attrs["outbreak"].value == "Outbreak 2024"
