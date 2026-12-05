package org.loculus.backend.log

import org.hamcrest.MatcherAssert.assertThat
import org.hamcrest.Matchers.`is`
import org.hamcrest.Matchers.nullValue
import org.junit.jupiter.api.Test
import org.junit.jupiter.params.ParameterizedTest
import org.junit.jupiter.params.provider.CsvSource

class EventLogTest {
    @ParameterizedTest
    @CsvSource(
        delimiter = '|',
        quoteCharacter = '"',
        value = [
            "Metadata file contains at least one duplicate submissionId: SAMPLE_C" +
                "|Metadata file contains at least one duplicate submissionId: <list>",
            "Sequence file contains at least one duplicate FASTA ID: a,b" +
                "|Sequence file contains at least one duplicate FASTA ID: <list>",
            "In metadata file: record #12: column `fastaIds` is empty. This is invalid. Full record: {a=b}" +
                "|In metadata file: record #<n>: column <v> is empty. This is invalid.",
            "Record #3 in the metadata file contains no value for 'id'. Row: x, y" +
                "|Record #<n> in the metadata file contains no value for <v>.",
            "In metadata file: record #2 with id 'S1': found duplicate fasta ids in column 'fastaIds': A, B" +
                "|In metadata file: record #<n> with id <v>: found duplicate fasta ids in column <v>: <list>",
            "The following file IDs do not exist: 1f2e, 9a8b|The following file IDs do not exist: <list>",
            "Metadata file contains duplicate fastaIds.|Metadata file contains duplicate fastaIds.",
        ],
    )
    fun `errorClassOf replaces values that differ between occurrences`(message: String, expected: String) {
        assertThat(errorClassOf(message), `is`(expected))
    }

    @ParameterizedTest
    @CsvSource(
        delimiter = '|',
        value = [
            "Mozilla/5.0 (X11; Linux x86_64) Gecko/20100101 Firefox/120.0|user|browser|firefox||website",
            "node|user|website_server|node||website",
            "python-httpx/0.27.0|user|cli|python-httpx|0.27.0|api",
            "curl/8.4.0|super_user|script|curl|8.4.0|api",
            "python-requests/2.31.0|preprocessing_pipeline|pipeline|python-requests|2.31.0|internal",
            "|anonymous|unknown|||api",
        ],
    )
    fun `clientOf classifies the caller`(
        userAgent: String?,
        actorRole: String,
        type: String,
        product: String?,
        version: String?,
        channel: String,
    ) {
        assertThat(clientOf(userAgent, actorRole), `is`(ClientInfo(type, product, version, channel)))
    }

    @Test
    fun `queryParamsOf keeps names and decoded values`() {
        assertThat(
            queryParamsOf("statusesFilter=RECEIVED&statusesFilter=PROCESSED&organism=a%20b&flag"),
            `is`(mapOf("flag" to "", "organism" to "a b", "statusesFilter" to "RECEIVED,PROCESSED")),
        )
    }

    @ParameterizedTest
    @CsvSource(value = ["''", "' '"])
    fun `errorClassOf is null for blank messages`(message: String) {
        assertThat(errorClassOf(message), nullValue())
    }
}
