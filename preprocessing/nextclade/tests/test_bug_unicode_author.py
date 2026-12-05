"""Minimal reproduction: Unicode author formatting breaks idempotence.

Bug: Character ǰ (U+01F0) uppercases to J̌ (J + U+030C combining caron),
which falls outside valid Latin range (≤U+024F), causing valid_authors
to reject its own formatted output.

Minimal input: "A, ǰ"
"""

import pytest
from loculus_preprocessing.processing_functions import (
    format_authors,
    remove_hyphen_spacing,
    valid_authors,
)


def test_unicode_author_idempotence():
    """format_authors output should be valid_authors-accepted."""
    authors = "A, ǰ"  # U+01F0 LATIN SMALL LETTER J WITH CARON
    assert valid_authors(authors), "Input should be valid"

    normalized = remove_hyphen_spacing(authors)
    formatted = format_authors(normalized)

    # BUG: formatted output is not valid
    assert valid_authors(formatted), (
        f"Formatted output {formatted!r} should be valid, "
        f"but valid_authors returns False"
    )