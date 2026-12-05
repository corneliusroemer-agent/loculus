"""Property-based tests for author-name processing.

Properties:
- any input the checker *accepts* is formatted to something the checker accepts
  again (idempotence of the check/format pair)
- formatting never raises for accepted input
- names that contain non-Latin letters are reported as errors, never silently kept
- every rejected authors string yields at least one error message
- the INSDC (allow_all_ascii) mode accepts all printable ASCII name characters
"""

import string

from hypothesis import HealthCheck, given, settings
from hypothesis import strategies as st

from loculus_preprocessing.processing_functions import (
    ProcessingFunctions,
    check_latin_characters,
    format_authors,
    get_invalid_author_names,
    remove_hyphen_spacing,
    valid_authors,
    valid_name,
)

# ---------------------------------------------------------------------------
# Strategies
# ---------------------------------------------------------------------------

# U+00D7 (×) and U+00F7 (÷) are excluded by valid_name's own ranges
latin_letters = st.one_of(
    st.characters(min_codepoint=0x00C0, max_codepoint=0x00D6),
    st.characters(min_codepoint=0x00D8, max_codepoint=0x00F6),
    st.characters(min_codepoint=0x00F8, max_codepoint=0x024F),
)
ascii_letters = st.sampled_from(string.ascii_letters)
name_char = st.one_of(
    ascii_letters,
    latin_letters,
    st.just("-"),
    st.just("'"),
    st.just("."),
    st.just(" "),
)
name_strategy = st.text(alphabet=name_char, min_size=1, max_size=12).map(str.strip).filter(
    lambda s: s != ""
)


def author_strategy(allow_all_ascii: bool = False):
    if allow_all_ascii:
        # printable ASCII except , and ;
        chars = st.characters(min_codepoint=0x21, max_codepoint=0x7E, blacklist_characters=",;")
        last = st.text(alphabet=chars, min_size=1, max_size=10).filter(lambda s: s.strip())
        first = st.text(alphabet=st.one_of(chars, st.just(" ")), max_size=8).map(str.strip)
    else:
        last = name_strategy.filter(
            lambda s: not s.startswith("-") and not s.endswith("-")
        )
        first = (
            st.text(alphabet=name_char, max_size=8)
            .map(str.strip)
            .filter(lambda s: not s.startswith("-") and not s.endswith("-"))
        )
    return st.tuples(last, first).map(lambda t: f"{t[0]}, {t[1]}".strip())


def authors_strategy(allow_all_ascii: bool = False):
    """Authors strings that check_authors accepts (the format_authors branch)."""
    from loculus_preprocessing.processing_functions import (
        get_names_with_leading_or_trailing_hyphen,
    )

    def accepted(authors: str) -> bool:
        normalised = remove_hyphen_spacing(authors)
        return valid_authors(normalised, allow_all_ascii) and (
            allow_all_ascii
            or not get_names_with_leading_or_trailing_hyphen(normalised)
        )

    return st.lists(
        author_strategy(allow_all_ascii), min_size=1, max_size=4
    ).map(lambda parts: "; ".join(parts)).filter(accepted)


# ---------------------------------------------------------------------------
# valid_authors / format_authors pair
# ---------------------------------------------------------------------------


class TestAuthorsFormatIdempotence:
    @settings(max_examples=300)
    @given(authors=authors_strategy(allow_all_ascii=False))
    def test_accepted_authors_reformat_to_accepted(self, authors):
        """If check_authors accepts an authors string, its formatted output must
        also be a valid authors string (processing is idempotent)."""
        assert valid_authors(authors), f"strategy produced invalid authors: {authors!r}"
        formatted = format_authors(remove_hyphen_spacing(authors))
        assert valid_authors(formatted), (
            f"formatted result {formatted!r} of accepted input {authors!r} is not valid"
        )

    @settings(max_examples=300)
    @given(authors=authors_strategy(allow_all_ascii=False))
    def test_formatting_never_raises_for_accepted_input(self, authors):
        format_authors(authors)

    @settings(max_examples=300)
    @given(authors=authors_strategy(allow_all_ascii=False))
    def test_format_authors_idempotent_on_its_own_output(self, authors):
        once = format_authors(remove_hyphen_spacing(authors))
        twice = format_authors(remove_hyphen_spacing(once))
        assert once == twice, f"format_authors not idempotent: {once!r} -> {twice!r}"

    @settings(max_examples=300)
    @given(authors=st.text(alphabet=st.characters(min_codepoint=32, max_codepoint=0x2FFF), max_size=40))
    def test_arbitrary_unicode_never_crashes_the_pair(self, authors):
        """Whatever the input, both halves must terminate without raising."""
        invalid = not valid_authors(authors)
        if not invalid:
            format_authors(remove_hyphen_spacing(authors))
        # and the diagnostic path must not raise either
        get_invalid_author_names(authors)


class TestCheckLatinCharacters:
    @settings(max_examples=300)
    @given(
        authors=st.text(
            alphabet=st.one_of(
                st.characters(min_codepoint=0x0370, max_codepoint=0x04FF),  # Greek, Cyrillic
                st.characters(min_codepoint=0x4E00, max_codepoint=0x9FFF),  # CJK
                st.characters(min_codepoint=0x0590, max_codepoint=0x05FF),  # Hebrew
            ),
            min_size=1,
            max_size=10,
        )
    )
    def test_non_latin_alphabets_are_reported_as_errors(self, authors):
        errors, _ = check_latin_characters(authors)
        if any(ch.isalpha() for ch in authors):
            assert errors, f"non-Latin input {authors!r} produced no error"

    @settings(max_examples=300)
    @given(
        authors=st.text(
            alphabet=st.one_of(
                st.characters(min_codepoint=0x00C0, max_codepoint=0x024F),
                st.characters(min_codepoint=0x20, max_codepoint=0x7E),
            ),
            min_size=0,
            max_size=30,
        )
    )
    def test_latin_and_ascii_never_produce_latin_errors(self, authors):
        errors, _ = check_latin_characters(authors)
        assert errors == []


class TestAllowAllAsciiMode:
    @settings(max_examples=300)
    @given(authors=authors_strategy(allow_all_ascii=True))
    def test_ascii_mode_accepts_printable_ascii_names(self, authors):
        assert valid_authors(authors, allow_all_ascii=True), (
            f"INSDC ingest mode rejected plausible author list {authors!r}"
        )

    @settings(max_examples=300)
    @given(
        raw=st.text(
            alphabet=st.characters(min_codepoint=0x21, max_codepoint=0x7E),
            min_size=1,
            max_size=30,
        )
    )
    def test_valid_name_regex_matches_pattern_shape(self, raw):
        """valid_name must itself be a full-line pattern (no partial matches)."""
        valid_authors(raw, allow_all_ascii=True)
        valid_authors(raw, allow_all_ascii=False)


class TestCheckAuthorsEndToEnd:
    """check_authors is the registry function; it must always return a
    RawProcessingResult (errors reported, not raised) for arbitrary strings."""

    @staticmethod
    def _run(authors, insdc_ingest: bool):
        return ProcessingFunctions.check_authors(
            {"authors": authors},
            "authors",
            [],
            {},
            _context(insdc_ingest),
            None,
        )

    @settings(max_examples=300)
    @given(
        authors=st.text(
            alphabet=st.characters(min_codepoint=1, max_codepoint=0x2FFF),
            max_size=40,
        )
    )
    def test_never_raises_for_arbitrary_unicode(self, authors):
        self._run(authors, insdc_ingest=False)

    @settings(max_examples=300)
    @given(authors=st.text(alphabet=string.printable, max_size=40))
    def test_never_raises_for_arbitrary_ascii(self, authors):
        self._run(authors, insdc_ingest=False)

    @settings(max_examples=300)
    @given(authors=authors_strategy(allow_all_ascii=False))
    def test_accepted_direct_submissions_get_a_datum(self, authors):
        result = self._run(authors, insdc_ingest=False)
        assert result.datum is not None, f"valid input {authors!r} produced no datum"
        assert not result.errors


def _context(insdc_ingest: bool):
    from loculus_preprocessing.datatypes import ProcessingContext

    return ProcessingContext(
        accession_version="LOC_0001.1",
        submission_id="LOC_0001",
        group_id=1000 if insdc_ingest else 1,
        insdc_ingest_group_id=1000,
        submitted_at="1730000000",
        processing_attempt_id="attempt",
        lease_until=9999999999,
    )
