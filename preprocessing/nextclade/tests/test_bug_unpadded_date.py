"""Minimal reproduction: check_date accepts unpadded dates verbatim.

Bug: check_date accepts dates like '2024-1-1' and returns them verbatim
instead of rejecting or normalizing to '2024-01-01'.

Minimal input: '2024-1-1'
"""

import pytest
from loculus_preprocessing.datatypes import ProcessingContext
from loculus_preprocessing.processing_functions import ProcessingFunctions


def make_context():
    return ProcessingContext(
        accession_version="LOC_0001.1",
        submission_id="LOC_0001",
        group_id=1,
        insdc_ingest_group_id=1000,
        submitted_at="1730000000",
        processing_attempt_id="attempt",
        lease_until=9999999999,
    )


def test_unpadded_date_rejected_or_normalized():
    """Unpadded date should be rejected (error) or normalized to YYYY-MM-DD."""
    unpadded_dates = ["2024-1-1", "2024-01-1", "2024-1-01"]

    for date_str in unpadded_dates:
        result = ProcessingFunctions.check_date(
            {"date": date_str}, "date", [], {}, make_context(), None
        )

        # BUG: returns verbatim non-ISO date instead of error or normalization
        if result.datum is not None and not result.errors:
            assert result.datum == "2024-01-01", (
                f"Unpadded input {date_str!r} stored verbatim as {result.datum!r}; "
                f"expected error or normalized '2024-01-01'"
            )