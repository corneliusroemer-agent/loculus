"""Minimal reproduction: ENA EMBL author formatting loses dot-separated initials.

Same bug as nextclade (duplicated code in ena_builders.py).

Minimal inputs:
- 'Xu, X.L.' -> 'Xu X.;' (loses 'L.')
- 'A, a' -> 'A a.;' (lowercase initial not capitalized)
- 'A,' -> 'A;' (empty first name handling)
"""

import pytest
from ena_deposition.ena_builders import reformat_authors_from_loculus_to_embl_style


def test_dot_separated_initials_preserved():
    """Every initial in dot-separated form should appear in EMBL output."""
    authors = "Xu, X.L."
    embl = reformat_authors_from_loculus_to_embl_style(authors)

    assert "L." in embl, (
        f"Dot-separated initial 'L.' lost in output {embl!r} "
        f"(from input {authors!r})"
    )


def test_lowercase_initial_capitalized():
    """Lowercase initials should be capitalized."""
    authors = "A, a"
    embl = reformat_authors_from_loculus_to_embl_style(authors)

    # BUG: outputs 'A a.;' with lowercase 'a'
    assert "A." in embl, f"Lowercase initial not capitalized: {embl!r}"


def test_empty_first_name_handled():
    """Author with only last name should format correctly."""
    authors = "A,"
    embl = reformat_authors_from_loculus_to_embl_style(authors)

    # BUG: outputs 'A;' - trailing semicolon but no space
    assert embl == "A;", f"Empty first name handling: {embl!r}"