"""Minimal reproduction: EMBL author formatting loses dot-separated initials.

Bug: reformat_authors_from_loculus_to_embl_style splits first names on
spaces only, so dot-separated initials like 'X.L.' are treated as a
single word and only the first initial is kept.

Minimal input: 'Xu, X.L.'
"""

import pytest
from loculus_preprocessing.embl import reformat_authors_from_loculus_to_embl_style


def test_dot_separated_initials_preserved():
    """Every initial in dot-separated form should appear in EMBL output."""
    authors = "Xu, X.L."  # Dot-separated initials (INSDC ingest format)
    embl = reformat_authors_from_loculus_to_embl_style(authors)

    # BUG: 'L.' initial is lost
    assert "L." in embl, (
        f"Dot-separated initial 'L.' lost in output {embl!r} "
        f"(from input {authors!r})"
    )
    # Expected: 'Xu X.L.' but got 'Xu X.'


def test_space_separated_initials_preserved():
    """Space-separated initials should continue to work."""
    authors = "Xu, X. L."  # Space-separated (direct submission format)
    embl = reformat_authors_from_loculus_to_embl_style(authors)

    assert "X." in embl and "L." in embl, (
        f"Space-separated initials lost in {embl!r}"
    )