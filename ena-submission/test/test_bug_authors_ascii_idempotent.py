"""Minimal reproduction: authors_to_ascii not idempotent.

Bug: authors_to_ascii splits on ';', processes each author, then joins
with '; '. Each round-trip adds a space after semicolons.

Minimal input: '0;0' -> '0; 0' -> '0;  0'
"""

import pytest
from ena_deposition.ena_builders import authors_to_ascii


def test_authors_to_ascii_idempotent():
    """Running authors_to_ascii twice should give same result."""
    text = "0;0"  # Simple ASCII with semicolon
    once = authors_to_ascii(text)
    twice = authors_to_ascii(once)

    # BUG: space accumulates each round-trip
    assert once == twice, (
        f"authors_to_ascii not idempotent: "
        f"{once!r} -> {twice!r}"
    )