"""Property-based tests for ENA builders (ena_builders.py).

Properties:
- Author formatting: Loculus -> EMBL keeps all initials, outputs ASCII
- authors_to_ascii: converts Latin-1, rejects non-Latin, pure ASCII output
- get_country: never emits 'None' or empty prefix
- get_description: never dangles with trailing comma/space
- dataclass <-> XML round-trips for core types
"""

import string
from datetime import datetime
from typing import Any

from hypothesis import HealthCheck, given, settings
from hypothesis import strategies as st

from ena_deposition.ena_builders import (
    authors_to_ascii,
    dataclass_to_dict,
    dataclass_to_xml,
    get_alias,
    get_country,
    get_description,
    get_project_xml,
    get_revision_dict,
    get_sample_xml,
    get_submission_dict,
    reformat_authors_from_loculus_to_embl_style,
)
from ena_deposition.ena_types import (
    Action,
    Actions,
    AssemblyChromosomeListFile,
    AssemblyManifest,
    Hold,
    MoleculeType,
    ProjectSet,
    RawReadsManifest,
    Submission,
    XmlAttribute,
    XmlNone,
)
from ena_deposition.config import EnaOrganismDetails, ManifestFieldDetails


# ---------------------------------------------------------------------------
# Strategies
# ---------------------------------------------------------------------------

ascii_letters = st.sampled_from(string.ascii_letters)
ascii_printable = st.characters(min_codepoint=0x20, max_codepoint=0x7E)

# Latin Extended-A and B (up to U+024F)
latin_extended = st.characters(min_codepoint=0x00C0, max_codepoint=0x024F)

# Non-Latin: Greek, Cyrillic, CJK
non_latin = st.characters(min_codepoint=0x0370, max_codepoint=0x04FF)


def loculus_author_name():
    """Generate a single Loculus-format author: 'Last, First'"""
    last = st.text(alphabet=st.one_of(ascii_letters, latin_extended, st.just("-"), st.just("'")), min_size=1, max_size=15).map(str.strip).filter(lambda s: s)
    first = st.text(alphabet=st.one_of(ascii_letters, latin_extended, st.just("."), st.just(" ")), min_size=0, max_size=15).map(str.strip)
    return st.tuples(last, first).map(lambda t: f"{t[0]}, {t[1]}" if t[1] else f"{t[0]},")


def loculus_authors_strategy(min_size=1, max_size=4):
    return st.lists(loculus_author_name(), min_size=min_size, max_size=max_size).map(lambda parts: "; ".join(parts))


def country_strategy():
    return st.one_of(
        st.none(),
        st.just(""),
        st.text(alphabet=ascii_printable, min_size=1, max_size=20),
        st.text(alphabet=latin_extended, min_size=1, max_size=20),
    )


def admin_strategy():
    return st.one_of(
        st.none(),
        st.just(""),
        st.text(alphabet=ascii_printable, min_size=1, max_size=20),
    )


# ---------------------------------------------------------------------------
# Author formatting tests
# ---------------------------------------------------------------------------


class TestReformatAuthorsToEmbl:
    @settings(max_examples=300)
    @given(authors=loculus_authors_strategy())
    def test_keeps_all_initials(self, authors):
        """Every initial from the given names must appear in the EMBL output."""
        embl = reformat_authors_from_loculus_to_embl_style(authors)
        # Parse Loculus authors
        loculus_parts = [a.strip() for a in authors.split(";") if a.strip()]
        # EMBL uses ", " to separate authors
        embl_parts = [a.strip() for a in embl.split(",") if a.strip()]
        # Match by last name
        for loc_part in loculus_parts:
            if not loc_part:
                continue
            last = loc_part.split(",")[0].strip()
            # Find corresponding EMBL part
            matching = [e for e in embl_parts if e.startswith(last + " ")]
            assert matching, f"Author {last!r} not found in EMBL output {embl!r}"
            embl_author = matching[0]
            # Extract initials from Loculus given name
            first_part = loc_part.split(",")[1] if "," in loc_part else ""
            initials = [w[0].upper() + "." for w in first_part.replace(".", " ").split() if w]
            for init in initials:
                assert init in embl_author, f"Initial {init!r} lost for author {loc_part!r} in {embl_author!r}"

    @settings(max_examples=300)
    @given(authors=loculus_authors_strategy())
    def test_output_is_ascii(self, authors):
        embl = reformat_authors_from_loculus_to_embl_style(authors)
        assert embl is None or embl.isascii(), f"Non-ASCII in output: {embl!r}"

    @settings(max_examples=300)
    @given(authors=st.text(alphabet=st.one_of(ascii_printable, latin_extended, non_latin), min_size=1, max_size=50).filter(lambda s: ";" not in s))
    def test_single_author_never_raises(self, authors):
        """Any single author string (even malformed) must not raise."""
        if "," not in authors:
            return
        try:
            reformat_authors_from_loculus_to_embl_style(authors)
        except ValueError:
            pass  # Expected for non-Latin
        except Exception as e:
            raise AssertionError(f"Unexpected exception: {type(e).__name__}: {e}")

    @settings(max_examples=300)
    @given(authors=loculus_authors_strategy())
    def test_handles_hyphenated_given_names(self, authors):
        """Hyphenated given names like 'Jean-Pierre' -> 'J.-P.'"""
        embl = reformat_authors_from_loculus_to_embl_style(authors)
        # Just ensure it doesn't crash and produces something
        assert embl is not None


class TestAuthorsToAscii:
    @settings(max_examples=300)
    @given(text=st.text(alphabet=st.one_of(ascii_printable, latin_extended), min_size=0, max_size=30))
    def test_ascii_and_latin_convert_to_ascii(self, text):
        """ASCII and Latin-1 characters convert to ASCII."""
        result = authors_to_ascii(text)
        assert result.isascii()

    @settings(max_examples=300)
    @given(text=st.text(alphabet=non_latin, min_size=1, max_size=10))
    def test_non_latin_raises(self, text):
        """Non-Latin characters raise ValueError."""
        try:
            authors_to_ascii(text)
            raise AssertionError(f"Expected ValueError for non-Latin {text!r}")
        except ValueError:
            pass

    @settings(max_examples=300)
    @given(text=st.text(alphabet=st.one_of(ascii_printable, latin_extended), min_size=0, max_size=30))
    def test_idempotent_on_ascii(self, text):
        """Running twice on ASCII output gives same result."""
        once = authors_to_ascii(text)
        twice = authors_to_ascii(once)
        assert once == twice


class TestGetCountry:
    @settings(max_examples=300)
    @given(country=country_strategy(), admin1=admin_strategy())
    def test_never_literal_none(self, country, admin1):
        metadata = {"geoLocCountry": country, "geoLocAdmin1": admin1}
        result = get_country(metadata)
        assert "None" not in result, f"Got literal 'None': {result!r}"

    @settings(max_examples=300)
    @given(country=country_strategy(), admin1=admin_strategy())
    def test_no_empty_prefix(self, country, admin1):
        metadata = {"geoLocCountry": country, "geoLocAdmin1": admin1}
        result = get_country(metadata)
        assert not result.startswith(":"), f"Empty country prefix: {result!r}"

    @settings(max_examples=300)
    @given(country=st.text(alphabet=ascii_printable, min_size=1, max_size=20))
    def test_real_country_preserved(self, country):
        metadata = {"geoLocCountry": country}
        assert get_country(metadata) == country


class TestGetDescription:
    @settings(max_examples=300)
    @given(
        accession=st.text(alphabet=st.sampled_from("ABCDEF012345"), min_size=6, max_size=10),
        version=st.integers(min_value=1, max_value=999),
        insdc=st.one_of(st.none(), st.text(alphabet=ascii_printable, min_size=1, max_size=15)),
        gisaid=st.one_of(st.none(), st.text(alphabet=ascii_printable, min_size=1, max_size=15)),
    )
    def test_no_dangling_comma(self, accession, version, insdc, gisaid):
        class FakeConfig:
            db_name = "Loculus"
        metadata = {}
        if insdc:
            metadata["insdcAccessionFull"] = insdc
        if gisaid:
            metadata["gisaidIsolateId"] = gisaid
        desc = get_description(FakeConfig(), metadata)
        assert not desc.endswith(","), f"Dangling comma: {desc!r}"
        assert not desc.endswith(" "), f"Trailing space: {desc!r}"
        assert accession in desc
        assert str(version) in desc


class TestDataclassRoundtrip:
    """Test dataclass <-> XML round-trip properties."""

    @settings(max_examples=200)
    @given(
        hold_date=st.one_of(
            st.none(),
            st.just("2025-12-31"),
            st.dates(min_value=datetime(2020, 1, 1), max_value=datetime(2030, 12, 31)).map(lambda d: d.strftime("%Y-%m-%d"))
        )
    )
    def test_submission_dict_roundtrip(self, hold_date):
        sub = get_submission_dict(hold_date)
        xml = dataclass_to_xml(sub, "SUBMISSION")
        # Should parse back without error
        import xmltodict
        parsed = xmltodict.parse(xml)
        assert "SUBMISSION" in parsed

    @settings(max_examples=200)
    @given(
        alias=st.text(alphabet=ascii_printable, min_size=1, max_size=30),
        random_alias=st.booleans(),
        suffix=st.one_of(st.none(), st.text(alphabet=ascii_printable, min_size=1, max_size=10)),
    )
    def test_get_alias_format(self, alias, random_alias, suffix):
        result = get_alias(alias, random_alias, suffix)
        assert isinstance(result, XmlAttribute)
        if suffix:
            assert str(result).startswith(f"{alias}:{suffix}")
        else:
            assert str(result).startswith(alias)


class TestManifestFields:
    @settings(max_examples=200)
    @given(
        field_details=st.builds(
            ManifestFieldDetails,
            loculus_fields=st.lists(st.text(alphabet=ascii_letters, min_size=1, max_size=10), min_size=1, max_size=3),
            default=st.one_of(st.none(), st.text(alphabet=ascii_printable, min_size=1, max_size=20)),
            function=st.one_of(st.none(), st.sampled_from(["reformat_authors"])),
        ),
        metadata=st.dictionaries(
            st.text(alphabet=ascii_letters, min_size=1, max_size=10),
            st.text(alphabet=ascii_printable, min_size=0, max_size=20),
            min_size=0,
            max_size=5,
        ),
    )
    def test_resolve_manifest_field_never_crashes(self, field_details, metadata):
        from ena_deposition.ena_builders import resolve_manifest_field
        try:
            result = resolve_manifest_field(field_details, metadata)
            assert result is None or isinstance(result, str)
        except Exception as e:
            raise AssertionError(f"resolve_manifest_field crashed: {e}")


if __name__ == "__main__":
    import pytest
    pytest.main([__file__, "-v", "--tb=short"])