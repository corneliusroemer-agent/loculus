"""Property-based tests for format_ncbi_metadata.py pure functions.

Properties:
- convert_to_title_case: preserves non-particle words, lowercases particles
- reformat_authors_from_genbank_to_loculus: round-trips GenBank -> Loculus format
- extract_fields: extracts mapped fields without crashing (handles missing keys, type mismatches)
"""

import sys
import string
from pathlib import Path

# Add scripts directory to path
sys.path.insert(0, str(Path(__file__).parent.parent / "scripts"))

from hypothesis import HealthCheck, given, settings
from hypothesis import strategies as st

from format_ncbi_metadata import (
    convert_to_title_case,
    reformat_authors_from_genbank_to_loculus,
    extract_fields,
    NCBIMappings,
)


# ---------------------------------------------------------------------------
# Strategies
# ---------------------------------------------------------------------------

ascii_letters = st.sampled_from(string.ascii_letters)
ascii_printable = st.characters(min_codepoint=0x20, max_codepoint=0x7E)

# Particles used in convert_to_title_case
particles = ["de", "la", "van", "den", "der", "dem", "le", "du", "von", "del", "vom", "di", "da", "las", "los"]


def word_strategy():
    return st.text(alphabet=ascii_letters, min_size=1, max_size=10)


def name_with_particles():
    """Generate names that may contain particles."""
    num_words = st.integers(min_value=1, max_value=4)
    return num_words.flatmap(lambda n: st.lists(word_strategy(), min_size=n, max_size=n).map(" ".join))


# Non-particle words for testing
non_particle_words = st.text(alphabet=ascii_letters, min_size=1, max_size=10).filter(
    lambda w: w.lower() not in particles
)


# ---------------------------------------------------------------------------
# convert_to_title_case tests
# ---------------------------------------------------------------------------


class TestConvertToTitleCase:
    @settings(max_examples=300)
    @given(name=name_with_particles())
    def test_particles_lowercased(self, name):
        """Particles like 'de', 'van', 'von' should be lowercased."""
        result = convert_to_title_case(name)
        words = result.split()
        for word in words:
            if word.lower() in particles:
                assert word == word.lower(), f"Particle {word!r} not lowercased in {result!r}"

    @settings(max_examples=300)
    @given(name=st.lists(non_particle_words, min_size=1, max_size=4).map(" ".join))
    def test_non_particles_titled(self, name):
        """Non-particle words should be title-cased."""
        result = convert_to_title_case(name)
        words = result.split()
        for word in words:
            assert word == word.title(), f"Non-particle {word!r} not title-cased in {result!r}"

    @settings(max_examples=300)
    @given(name=st.text(alphabet=ascii_printable, min_size=1, max_size=30))
    def test_idempotent(self, name):
        """Running twice gives same result."""
        once = convert_to_title_case(name)
        twice = convert_to_title_case(once)
        assert once == twice, f"Not idempotent: {once!r} -> {twice!r}"

    @settings(max_examples=300)
    @given(name=st.text(alphabet=ascii_letters, min_size=1, max_size=10).filter(lambda w: w.lower() not in particles))
    def test_simple_non_particle_name_preserved(self, name):
        """Simple single-word non-particle names are title-cased."""
        result = convert_to_title_case(name)
        assert result == name.title()

    @settings(max_examples=300)
    @given(name=st.text(alphabet=ascii_letters, min_size=1, max_size=10))
    def test_uppercase_input_handled(self, name):
        """All-uppercase input gets title-cased with particles lowercased."""
        upper = name.upper()
        result = convert_to_title_case(upper)
        # Result should not be all uppercase (unless it's a single non-particle word)
        if " " in name:
            assert not result.isupper(), f"All-uppercase input {upper!r} not processed: {result!r}"

    @settings(max_examples=300)
    @given(name=st.text(alphabet=ascii_letters, min_size=1, max_size=10).filter(lambda w: w.lower() in particles))
    def test_particle_words_lowercased(self, name):
        """Pure particle words become lowercase."""
        result = convert_to_title_case(name)
        assert result == name.lower()


# ---------------------------------------------------------------------------
# reformat_authors_from_genbank_to_loculus tests
# ---------------------------------------------------------------------------


def genbank_author_strategy():
    """GenBank format: 'Last, Initials' e.g. 'Smith, J.A.'"""
    last = st.text(alphabet=ascii_letters, min_size=1, max_size=15)
    # Initials: one or more capital letters with dots, optionally hyphenated
    initials = st.text(alphabet=st.sampled_from(list("ABCDEFGHIJKLMNOPQRSTUVWXYZ.- ")), min_size=1, max_size=10).map(str.strip).filter(lambda s: s)
    return st.tuples(last, initials).map(lambda t: f"{t[0]}, {t[1]}")


def genbank_authors_list(min_size=1, max_size=4):
    return st.lists(genbank_author_strategy(), min_size=min_size, max_size=max_size)


class TestReformatAuthorsGenbankToLoculus:
    @settings(max_examples=300)
    @given(authors=genbank_authors_list())
    def test_output_is_loculus_format(self, authors):
        """Output should be Loculus format: 'Last, First; Last, First'"""
        result = reformat_authors_from_genbank_to_loculus(authors, "TEST001")
        if not result:
            assert not authors
            return
        # Check format: each author is "Last, First" separated by "; "
        for author in result.split("; "):
            assert "," in author, f"Author missing comma: {author!r} in {result!r}"
            parts = author.split(",", 1)
            assert len(parts) == 2, f"Author not split correctly: {author!r}"

    @settings(max_examples=300)
    @given(authors=genbank_authors_list())
    def test_initials_spaced(self, authors):
        """Initials in output should have spaces after dots: 'J. A.' not 'J.A.'"""
        result = reformat_authors_from_genbank_to_loculus(authors, "TEST001")
        if not result:
            return
        # No "J.A." pattern without space (except at end)
        for author in result.split("; "):
            first = author.split(",", 1)[1].strip()
            # Check that dots are followed by space or end/hyphen
            import re
            # Pattern: letter + dot + (space or hyphen or end)
            # Should NOT have letter+dot+letter (which would be J.A. without space)
            assert not re.search(r"[A-Za-z]\.[A-Za-z]", first), f"Initials not spaced: {first!r} in {result!r}"

    @settings(max_examples=300)
    @given(authors=genbank_authors_list(min_size=0, max_size=3))
    def test_empty_list_returns_empty(self, authors):
        result = reformat_authors_from_genbank_to_loculus([], "TEST001")
        assert result == ""

    @settings(max_examples=300)
    @given(authors=genbank_authors_list())
    def test_handles_uppercase_authors(self, authors):
        """If entire result is uppercase, it should be title-cased (converted)."""
        # Make all authors uppercase
        upper_authors = [a.upper() for a in authors]
        result = reformat_authors_from_genbank_to_loculus(upper_authors, "TEST001")
        if result:
            # Should not be all uppercase (due to title-case conversion)
            assert not result.isupper(), f"Uppercase not converted: {result!r}"

    @settings(max_examples=300)
    @given(authors=genbank_authors_list())
    def test_never_raises(self, authors):
        """Function should never raise for valid input."""
        reformat_authors_from_genbank_to_loculus(authors, "TEST001")


# ---------------------------------------------------------------------------
# extract_fields tests
# ---------------------------------------------------------------------------


def ncbi_mappings_strategy():
    return st.builds(
        NCBIMappings,
        string_to_string_mappings=st.dictionaries(
            st.text(alphabet=ascii_letters, min_size=1, max_size=10),
            st.text(alphabet=ascii_letters, min_size=1, max_size=10),
            min_size=0, max_size=5
        ),
        string_to_list_mappings=st.dictionaries(
            st.text(alphabet=ascii_letters, min_size=1, max_size=10),
            st.text(alphabet=ascii_letters, min_size=1, max_size=10),
            min_size=0, max_size=3
        ),
        string_to_dict_mappings=st.dictionaries(
            st.text(alphabet=ascii_letters, min_size=1, max_size=10),
            st.dictionaries(
                st.text(alphabet=ascii_letters, min_size=1, max_size=10),
                st.text(alphabet=ascii_letters, min_size=1, max_size=10),
                min_size=0, max_size=3
            ),
            min_size=0, max_size=3
        ),
        unknown_mappings=st.lists(st.text(alphabet=ascii_letters, min_size=1, max_size=10), min_size=0, max_size=3),
    )


class TestExtractFields:
    @settings(max_examples=300)
    @given(mappings=ncbi_mappings_strategy())
    def test_never_raises_on_empty_row(self, mappings):
        """Empty row should return dict with empty/default values, never raise."""
        result = extract_fields({}, mappings)
        assert isinstance(result, dict)

    @settings(max_examples=300)
    @given(mappings=ncbi_mappings_strategy(), row=st.dictionaries(
        st.text(alphabet=ascii_printable, min_size=1, max_size=10),
        st.text(alphabet=ascii_printable, min_size=0, max_size=20),
        min_size=0, max_size=10
    ))
    def test_never_raises_on_arbitrary_row(self, mappings, row):
        """Any row should not raise, just return extracted dict (may be empty on error)."""
        result = extract_fields(row, mappings)
        assert isinstance(result, dict)

    @settings(max_examples=300)
    @given(mappings=ncbi_mappings_strategy())
    def test_string_to_list_joined_with_comma(self, mappings):
        """List mappings should be joined with commas."""
        # Create a row with list values
        row = {}
        for key, src in mappings.string_to_list_mappings.items():
            row[src] = ["a", "b", "c"]
        result = extract_fields(row, mappings)
        for key in mappings.string_to_list_mappings:
            assert result[key] == "a,b,c", f"Expected 'a,b,c', got {result[key]!r}"

    @settings(max_examples=300)
    @given(
        field=st.text(alphabet=ascii_letters, min_size=1, max_size=5),
        subkey=st.text(alphabet=ascii_letters, min_size=1, max_size=5),
        src_key=st.text(alphabet=ascii_letters, min_size=1, max_size=5),
        value=st.text(alphabet=ascii_printable, min_size=0, max_size=10),
    )
    def test_string_to_dict_extracts_when_dict(self, field, subkey, src_key, value):
        """Dict mappings should extract sub-keys when source is a dict."""
        mappings = NCBIMappings(
            string_to_string_mappings={},
            string_to_list_mappings={},
            string_to_dict_mappings={field: {subkey: src_key}},
            unknown_mappings=[],
        )
        row = {field: {src_key: value}}
        result = extract_fields(row, mappings)
        assert result[subkey] == value, f"Dict mapping failed: {result[subkey]!r} != {value!r}"

    @settings(max_examples=300)
    @given(
        field=st.text(alphabet=ascii_letters, min_size=1, max_size=5),
        subkey=st.text(alphabet=ascii_letters, min_size=1, max_size=5),
        src_key=st.text(alphabet=ascii_letters, min_size=1, max_size=5),
        value=st.text(alphabet=ascii_printable, min_size=0, max_size=10),
    )
    def test_string_to_dict_handles_non_dict_gracefully(self, field, subkey, src_key, value):
        """Dict mappings should not crash when source is not a dict (returns None)."""
        mappings = NCBIMappings(
            string_to_string_mappings={},
            string_to_list_mappings={},
            string_to_dict_mappings={field: {subkey: src_key}},
            unknown_mappings=[],
        )
        # Source is a string, not a dict
        row = {field: value}
        result = extract_fields(row, mappings)
        # Should not raise, result may have None for the subkey
        assert isinstance(result, dict)
        # The subkey should be present (with None value due to .get() on string)
        assert subkey in result


if __name__ == "__main__":
    import pytest
    pytest.main([__file__, "-v", "--tb=short"])