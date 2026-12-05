"""Minimal reproduction: ena-submission get_country same bugs as nextclade.

Bug: get_country returns 'None: admin' when country=None,
and ': admin' when country='', and None when both None.

Minimal inputs:
- country=None, admin1='0' -> 'None: 0'
- country=None, admin1=None -> None (not string)
- country='', admin1='0' -> ': 0'
"""

import pytest
from ena_deposition.ena_builders import get_country
from ena_deposition.ena_types import DEFAULT_EMBL_PROPERTY_FIELDS


def test_country_none_not_literal():
    """country=None should not produce literal 'None' string."""
    metadata = {"geoLocCountry": None, "geoLocAdmin1": "0"}
    result = get_country(metadata)

    # BUG: returns 'None: 0'
    assert "None" not in result, f"Got literal 'None': {result!r}"


def test_country_none_admin_none_returns_string():
    """Both None should return string, not None."""
    metadata = {"geoLocCountry": None, "geoLocAdmin1": None}
    result = get_country(metadata)

    # BUG: returns None (not string)
    assert isinstance(result, str), f"Expected string, got {type(result).__name__}: {result!r}"


def test_country_empty_no_prefix():
    """Empty country should not produce ': admin' prefix."""
    metadata = {"geoLocCountry": "", "geoLocAdmin1": "0"}
    result = get_country(metadata)

    # BUG: returns ': 0'
    assert not result.startswith(":"), f"Empty country prefix: {result!r}"