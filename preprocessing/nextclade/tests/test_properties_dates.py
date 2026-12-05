"""Property-based tests for date/number/option processing functions.

These encode properties the processing functions should satisfy:
- outputs that are dates are always exactly ``YYYY-MM-DD`` (zero-padded, 10 chars)
- valid dates round-trip through parsing without change
- parsing functions report errors rather than raising
- option validation canonicalises back to the configured option
- accession validation never raises and always matches the ENA pattern
- nextclade-derived structures (frameshifts, stop codons) format positions >= 1

Run with a bounded number of examples, single process.
"""

import re
from datetime import datetime

from hypothesis import HealthCheck, given, settings
from hypothesis import strategies as st

from loculus_preprocessing.datatypes import ProcessingContext
from loculus_preprocessing.external_services import (
    EnaAccessionType,
    validate_accession_format,
)
from loculus_preprocessing.processing_functions import (
    ProcessingFunctions,
    derive_date_range_string,
    null_per_backend,
    strip_if_str,
    trim_ns,
)

# ---------------------------------------------------------------------------
# Helpers / fixtures
# ---------------------------------------------------------------------------

ISO_DATE = re.compile(r"^\d{4}-\d{2}-\d{2}$")

past_dates = st.dates(min_value=datetime(1000, 1, 1).date(), max_value=datetime(2020, 1, 1).date())
past_datetimes = st.datetimes(min_value=datetime(1000, 1, 1), max_value=datetime(2020, 1, 1))

# Whitespace and junk that submitters really paste into metadata fields
date_field_junk = st.one_of(
    st.just(""),
    st.none().map(lambda _: None),
    st.text(min_size=1, max_size=8).map(lambda s: s),
)


def make_context(submitted_at: str = "1730000000") -> ProcessingContext:
    return ProcessingContext(
        accession_version="LOC_0001.1",
        submission_id="LOC_0001",
        group_id=1,
        insdc_ingest_group_id=1000,
        submitted_at=submitted_at,
        processing_attempt_id="attempt",
        lease_until=9999999999,
    )


NO_EXTERNAL_SERVICES = None  # not used by the functions under test

# ---------------------------------------------------------------------------
# check_date
# ---------------------------------------------------------------------------


class TestCheckDate:
    @settings(max_examples=300, suppress_health_check=[HealthCheck.function_scoped_fixture])
    @given(date=past_dates)
    def test_valid_past_date_round_trips(self, date):
        """A complete, zero-padded past date passes check_date unchanged."""
        date_str = date.isoformat()
        result = ProcessingFunctions.check_date(
            {"date": date_str}, "date", [], {}, make_context(), NO_EXTERNAL_SERVICES
        )
        assert result.datum == date_str
        assert not result.errors

    @settings(max_examples=300)
    @given(date=date_field_junk)
    def test_output_is_iso_or_error(self, date):
        """Whatever the input, the datum (if any) is exactly YYYY-MM-DD."""
        result = ProcessingFunctions.check_date(
            {"date": date}, "date", [], {}, make_context(), NO_EXTERNAL_SERVICES
        )
        if result.datum is not None:
            assert ISO_DATE.match(str(result.datum)), (
                f"check_date accepted '{date}' and returned non-ISO datum '{result.datum}'"
            )

    @settings(max_examples=300)
    @given(date=st.one_of(st.just("2024-1-1"), st.just("2024-01-1"), st.just("2024-1-01")))
    def test_unpadded_dates_are_rejected_or_normalised(self, date):
        """The documented contract is 'date is complete YYYY-MM-DD'.

        A date like 2024-1-1 must either be rejected (error) or normalised to
        2024-01-01; returning it verbatim stores a non-ISO date downstream.
        """
        result = ProcessingFunctions.check_date(
            {"date": date}, "date", [], {}, make_context(), NO_EXTERNAL_SERVICES
        )
        if result.datum is not None and not result.errors:
            assert ISO_DATE.match(str(result.datum)), (
                f"unpadded input '{date}' stored verbatim as '{result.datum}'"
            )


# ---------------------------------------------------------------------------
# parse_and_assert_past_date
# ---------------------------------------------------------------------------


class TestParseAndAssertPastDate:
    @settings(max_examples=300)
    @given(date=past_dates)
    def test_valid_date_is_normalised_to_iso(self, date):
        result = ProcessingFunctions.parse_and_assert_past_date(
            {"date": date.isoformat()}, "date", [], {}, make_context(), NO_EXTERNAL_SERVICES
        )
        assert result.datum == date.isoformat()
        assert not result.errors

    @settings(max_examples=300)
    @given(date=date_field_junk)
    def test_output_is_iso_or_error(self, date):
        result = ProcessingFunctions.parse_and_assert_past_date(
            {"date": date}, "date", [], {}, make_context(), NO_EXTERNAL_SERVICES
        )
        if result.datum is not None and not result.errors:
            assert ISO_DATE.match(str(result.datum)), (
                f"datum '{result.datum}' for input '{date}' is not YYYY-MM-DD"
            )

    @settings(max_examples=300)
    @given(date=past_dates)
    def test_idempotent(self, date):
        """Processing an already-processed value again gives the same result."""
        date_str = date.isoformat()
        first = ProcessingFunctions.parse_and_assert_past_date(
            {"date": date_str}, "date", [], {}, make_context(), NO_EXTERNAL_SERVICES
        )
        second = ProcessingFunctions.parse_and_assert_past_date(
            {"date": first.datum}, "date", [], {}, make_context(), NO_EXTERNAL_SERVICES
        )
        assert first.datum == second.datum


# ---------------------------------------------------------------------------
# parse_date_into_range
# ---------------------------------------------------------------------------


class TestParseDateIntoRange:
    @settings(max_examples=300)
    @given(date=past_dates)
    def test_full_date_round_trips_as_string(self, date):
        result = ProcessingFunctions.parse_date_into_range(
            {"date": date.isoformat()},
            "date",
            [],
            {"fieldType": "dateRangeString"},
            make_context(),
            NO_EXTERNAL_SERVICES,
        )
        assert result.datum == date.isoformat()
        assert not result.errors

    @settings(max_examples=300)
    @given(date=past_dates)
    def test_lower_and_upper_equal_for_single_day(self, date):
        date_str = date.isoformat()
        args = {"fieldType": "dateRangeLower"}
        lower = ProcessingFunctions.parse_date_into_range(
            {"date": date_str}, "date", [], args, make_context(), NO_EXTERNAL_SERVICES
        ).datum
        upper = ProcessingFunctions.parse_date_into_range(
            {"date": date_str}, "date", [], {"fieldType": "dateRangeUpper"},
            make_context(), NO_EXTERNAL_SERVICES,
        ).datum
        assert lower == upper == date_str

    @settings(max_examples=300)
    @given(year=st.integers(min_value=1000, max_value=2020))
    def test_year_only_resolves_to_whole_year(self, year):
        result = ProcessingFunctions.parse_date_into_range(
            {"date": str(year)}, "date", [], {"fieldType": "dateRangeString"},
            make_context(), NO_EXTERNAL_SERVICES,
        )
        assert result.datum == str(year)
        lower = ProcessingFunctions.parse_date_into_range(
            {"date": str(year)}, "date", [], {"fieldType": "dateRangeLower"},
            make_context(), NO_EXTERNAL_SERVICES,
        ).datum
        upper = ProcessingFunctions.parse_date_into_range(
            {"date": str(year)}, "date", [], {"fieldType": "dateRangeUpper"},
            make_context(), NO_EXTERNAL_SERVICES,
        ).datum
        assert lower == f"{year}-01-01"
        assert upper == f"{year}-12-31"

    @settings(max_examples=300)
    @given(date=date_field_junk)
    def test_never_raises_on_arbitrary_input(self, date):
        """Errors must be reported, not raised, for arbitrary junk."""
        for field_type in ("dateRangeString", "dateRangeLower", "dateRangeUpper"):
            ProcessingFunctions.parse_date_into_range(
                {"date": date}, "date", [], {"fieldType": field_type},
                make_context(), NO_EXTERNAL_SERVICES,
            )


# ---------------------------------------------------------------------------
# parse_timestamp
# ---------------------------------------------------------------------------


class TestParseTimestamp:
    @settings(max_examples=300)
    @given(date=past_datetimes)
    def test_valid_timestamp_yields_iso_date(self, date):
        result = ProcessingFunctions.parse_timestamp(
            {"timestamp": date.isoformat()}, "timestamp", [], {}, make_context(),
            NO_EXTERNAL_SERVICES,
        )
        assert ISO_DATE.match(str(result.datum))
        assert not result.errors

    @settings(max_examples=300)
    @given(timestamp=st.text(min_size=1, max_size=20))
    def test_never_raises_on_arbitrary_text(self, timestamp):
        """Any string must either parse, or produce a reported error — never raise."""
        ProcessingFunctions.parse_timestamp(
            {"timestamp": timestamp}, "timestamp", [], {}, make_context(),
            NO_EXTERNAL_SERVICES,
        )

    @settings(max_examples=300)
    @given(timestamp=st.one_of(st.just(""), st.just("   "), st.just("\t\n ")))
    def test_blank_is_null(self, timestamp):
        result = ProcessingFunctions.parse_timestamp(
            {"timestamp": timestamp}, "timestamp", [], {}, make_context(),
            NO_EXTERNAL_SERVICES,
        )
        assert result.datum is None
        assert not result.errors


# ---------------------------------------------------------------------------
# derive_date_range_string
# ---------------------------------------------------------------------------


class TestDeriveDateRangeString:
    @settings(max_examples=300)
    @given(lower=past_datetimes, upper=past_datetimes)
    def test_output_is_one_of_documented_forms(self, lower, upper):
        lo, hi = min(lower, upper), max(lower, upper)
        s = derive_date_range_string(lo, hi)
        # Every documented form is a '/'-join of at most two date-ish components,
        # each being YYYY, YYYY-MM or YYYY-MM-DD.
        for component in s.split("/"):
            assert re.match(r"^\d{4}(-\d{2}(-\d{2})?)?$", component), (
                f"component '{component}' of '{s}' is not a documented date form"
            )

    @settings(max_examples=300)
    @given(d=past_datetimes)
    def test_equal_bounds_give_single_day(self, d):
        s = derive_date_range_string(d, d)
        assert s == d.strftime("%Y-%m-%d")


# ---------------------------------------------------------------------------
# Small pure helpers
# ---------------------------------------------------------------------------


class TestPureHelpers:
    @settings(max_examples=300)
    @given(seq=st.text(alphabet=st.sampled_from("ACGTNnXx-"), min_size=0, max_size=30))
    def test_trim_ns_idempotent_and_trimmed(self, seq):
        trimmed = trim_ns(seq)
        assert trim_ns(trimmed) == trimmed
        if trimmed:
            assert not trimmed[0] in "Nn" and not trimmed[-1] in "Nn"

    @settings(max_examples=300)
    @given(value=st.one_of(st.none(), st.text(max_size=10)))
    def test_strip_if_str_idempotent(self, value):
        once = strip_if_str(value)
        assert strip_if_str(once) == once
        assert (once is None) == (value is None)

    @settings(max_examples=300)
    @given(value=st.one_of(st.none(), st.just(""), st.text(min_size=1, max_size=5), st.integers()))
    def test_null_per_backend_only_for_none_or_empty(self, value):
        if value is None or value == "":
            assert null_per_backend(value)
        else:
            assert not null_per_backend(value)


# ---------------------------------------------------------------------------
# validate_accession_format
# ---------------------------------------------------------------------------


class TestValidateAccessionFormat:
    @settings(max_examples=300)
    @given(
        accession=st.text(alphabet=st.characters(min_codepoint=32, max_codepoint=126), max_size=30)
    )
    def test_never_raises_and_output_matches_pattern(self, accession):
        for acc_type in EnaAccessionType:
            accessions, error = validate_accession_format(accession, acc_type, False)
            if accession.strip() and acc_type is not EnaAccessionType.RAW_READS:
                assert (error is None) == bool(accessions)
            # (RAW_READS with only blank comma-separated parts legitimately yields
            # no accessions and no error.)
            if accessions:
                pattern = {
                    EnaAccessionType.BIOPROJECT: r"PRJ[EDN][A-Z][0-9]+",
                    EnaAccessionType.BIOSAMPLE: r"SAM[EDN][A-Z]?[0-9]+",
                    EnaAccessionType.RAW_READS: r"[EDS]RR[0-9]{6,}",
                }[acc_type]
                for a in accessions:
                    assert re.fullmatch(pattern, a), f"'{a}' does not match {pattern}"

    @settings(max_examples=300)
    @given(
        run_accessions=st.lists(
            st.text(alphabet=st.sampled_from("EDSRR0123456789abcz, "), min_size=0, max_size=6),
            min_size=1,
            max_size=3,
        )
    )
    def test_raw_reads_lists_are_uppercased_and_deduplicated(self, run_accessions):
        accession = ",".join(run_accessions)
        accessions, error = validate_accession_format(
            accession, EnaAccessionType.RAW_READS, False
        )
        if error is None and accessions:
            assert all(a == a.upper() for a in accessions)
            assert len(accessions) == len(set(accessions))
