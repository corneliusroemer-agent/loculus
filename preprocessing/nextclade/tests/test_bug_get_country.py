"""Minimal reproduction: get_country emits literal 'None' or empty prefix.

Bug: get_country returns 'None' when country=None, and ': admin' when
country is empty string.

Minimal inputs: country=None, admin1=None -> 'None'
                country='', admin1='0' -> ': 0'
"""

import pytest
from types import SimpleNamespace
from loculus_preprocessing.embl import get_country


def make_config():
    return SimpleNamespace(
        embl=SimpleNamespace(
            country_property="geoLocCountry",
            admin_level_properties=["geoLocAdmin1"],
        )
    )


def test_country_none_not_literal():
    """country=None should not produce literal 'None' string."""
    metadata = {"geoLocCountry": None, "geoLocAdmin1": None}
    result = get_country(metadata, make_config())

    # BUG: returns 'None' literal
    assert result != "None", f"Got literal 'None': {result!r}"
    # Should be 'Unknown' or empty


def test_country_empty_no_prefix():
    """Empty country should not produce ': admin' prefix."""
    metadata = {"geoLocCountry": "", "geoLocAdmin1": "0"}
    result = get_country(metadata, make_config())

    # BUG: returns ': 0'
    assert not result.startswith(":"), f"Empty country prefix: {result!r}"