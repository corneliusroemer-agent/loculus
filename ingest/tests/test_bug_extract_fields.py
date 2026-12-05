"""Minimal reproduction: extract_fields crashes on string-valued dict mapping source.

Bug: string_to_dict_mappings assumes source field is a dict; crashes with
AttributeError if it's a string (e.g., empty string).

Minimal input:
  mappings = NCBIMappings(string_to_dict_mappings={'A': {'A': 'A'}}, ...)
  row = {'A': ''}  # String, not dict
  -> AttributeError: 'str' object has no attribute 'get'
"""

import sys
from pathlib import Path
sys.path.insert(0, str(Path(__file__).parent.parent / "scripts"))

import pytest
from format_ncbi_metadata import extract_fields, NCBIMappings


def test_extract_fields_handles_string_dict_source():
    """string_to_dict_mappings should not crash when source is a string."""
    mappings = NCBIMappings(
        string_to_string_mappings={},
        string_to_list_mappings={},
        string_to_dict_mappings={'field': {'subkey': 'source_key'}},
        unknown_mappings=[],
    )
    # Source field contains a string, not a dict
    row = {'field': ''}

    # BUG: crashes with AttributeError: 'str' object has no attribute 'get'
    result = extract_fields(row, mappings)

    # Should not raise, should return dict with subkey=None
    assert isinstance(result, dict)
    assert 'subkey' in result