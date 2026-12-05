"""Property-based tests for the EMBL flatfile helpers in loculus_preprocessing.embl.

Properties:
- authors strings in Loculus's own documented format convert to EMBL RA-line style
  keeping ALL given-name initials (the format the EMBL spec requires)
- output is pure ASCII and never raises for Latin-extended input
- get_country never emits the literal string 'None' or an empty country component
- get_description never ends in a dangling comma
"""

import string

from hypothesis import HealthCheck, given, settings
from hypothesis import strategies as st

from loculus_preprocessing.embl import (
    get_authors,
    get_country,
    get_description,
    reformat_authors_from_loculus_to_embl_style,
)

# A given name in the two forms Loculus stores:
#   initials separated by spaces: "X. L." (direct submissions, via format_authors)
#   initials separated by dots only:  "X.L." (INSDC ingested authors, and the
#   form used in Loculus's own error-message examples)
first_names = st.sampled_from(["X. L.", "X.L.", "Tom", "Anna Maria", "Jean-Pierre", "J.-P.", ""])
last_names = st.sampled_from(["Xu", "Tshibangu", "O'Brien", "Müller", "de la Fuente", "Smith"])


def loculus_authors(min_size=1, max_size=4):
    def render(pair):
        last, first = pair
        # canonical Loculus author; surname-only is 'Xu,'
        return f"{last}, {first}" if first else f"{last},"

    return st.lists(
        st.tuples(last_names, first_names), min_size=min_size, max_size=max_size
    ).map(lambda pairs: "; ".join(render(pair) for pair in pairs))


class TestAuthorsToEmbl:
    @settings(max_examples=300)
    @given(authors=loculus_authors())
    def test_every_initial_is_kept(self, authors):
        """'Doe, J. A.; Xu, X.L.' must become 'Doe J.A., Xu X.L.' — the EMBL
        spec keeps every initial, just without the spaces."""
        embl = reformat_authors_from_loculus_to_embl_style(authors)
        # EMBL separates author names by commas and terminates the line by ';'
        for loculus_author, embl_author in zip(
            [a for a in authors.split(";") if a], embl.split(", "), strict=True
        ):
            last, first = loculus_author.split(",")[0], loculus_author.split(",")[1]
            # every alphabetic initial of the given name must survive
            for initial in [w[0] for w in first.replace(".", " ").replace("-", " ").split() if w]:
                assert f"{initial.upper()}." in embl_author, (
                    f"initial '{initial}.' of author '{loculus_author}' lost in '{embl_author}' "
                    f"(from {authors!r})"
                )

    @settings(max_examples=300)
    @given(authors=loculus_authors())
    def test_output_is_ascii(self, authors):
        embl = reformat_authors_from_loculus_to_embl_style(authors)
        assert embl.isascii()

    @settings(max_examples=300)
    @given(
        authors=st.text(
            alphabet=st.one_of(
                st.characters(min_codepoint=0x20, max_codepoint=0x7E),
                st.characters(min_codepoint=0x00C0, max_codepoint=0x024F),
            ),
            min_size=1,
            max_size=40,
        ).filter(lambda s: ";" not in s)
    )
    def test_single_loculus_author_never_raises(self, authors):
        """A stored Loculus authors string always separates last and first name
        by a comma (check_authors enforces this). A single author without a
        trailing semicolon is the shape that reaches get_authors."""
        if "," not in authors:
            return  # not a Loculus-format author; crash documented separately
        reformat_authors_from_loculus_to_embl_style(authors)

    @settings(max_examples=300)
    @given(authors=loculus_authors(min_size=0, max_size=3))
    def test_get_authors_accepts_valid_loculus_format(self, authors):
        get_authors(authors)


class TestGetCountry:
    @staticmethod
    def _config():
        import types

        return types.SimpleNamespace(
            embl=types.SimpleNamespace(
                country_property="geoLocCountry",
                admin_level_properties=["geoLocAdmin1", "geoLocAdmin2"],
            )
        )

    @settings(max_examples=300)
    @given(
        country=st.one_of(st.none(), st.just(""), st.text(min_size=1, max_size=10)),
        admin1=st.one_of(st.none(), st.just(""), st.text(min_size=1, max_size=10)),
    )
    def test_never_contains_literal_none_or_empty_prefix(self, country, admin1):
        """geo_loc_name must be a real country (possibly with admin levels),
        never 'None: X', ': X' etc."""
        metadata = {"geoLocCountry": country, "geoLocAdmin1": admin1}
        result = get_country(metadata, self._config())
        assert "None" not in result, f"country rendered as {result!r}"
        assert not result.startswith(":"), f"country rendered as {result!r}"

    @settings(max_examples=300)
    @given(country=st.text(min_size=1, max_size=10))
    def test_real_country_untouched(self, country):
        metadata = {"geoLocCountry": country}
        assert get_country(metadata, self._config()) == country


class TestGetDescription:
    @settings(max_examples=300)
    @given(
        accession=st.text(alphabet=st.sampled_from("ABCxyz012"), min_size=1, max_size=8),
        version=st.integers(min_value=1, max_value=99),
        insdc=st.one_of(st.none(), st.text(min_size=1, max_size=10)),
        gisaid=st.one_of(st.none(), st.text(min_size=1, max_size=10)),
    )
    def test_description_never_dangles(self, accession, version, insdc, gisaid):
        metadata = {}
        if insdc is not None:
            metadata["insdcAccessionFull"] = insdc
        if gisaid is not None:
            metadata["gisaidIsolateId"] = gisaid
        description = get_description(accession, version, "Loculus", metadata, None)
        assert not description.endswith(",") and not description.endswith(" ")
        assert accession in description and str(version) in description
