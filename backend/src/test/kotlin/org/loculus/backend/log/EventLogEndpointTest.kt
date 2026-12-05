package org.loculus.backend.log

import com.fasterxml.jackson.module.kotlin.jacksonObjectMapper
import org.hamcrest.MatcherAssert.assertThat
import org.hamcrest.Matchers.contains
import org.hamcrest.Matchers.empty
import org.hamcrest.Matchers.greaterThan
import org.hamcrest.Matchers.hasEntry
import org.hamcrest.Matchers.hasKey
import org.hamcrest.Matchers.hasSize
import org.hamcrest.Matchers.`is`
import org.hamcrest.Matchers.not
import org.hamcrest.Matchers.nullValue
import org.junit.jupiter.api.BeforeEach
import org.junit.jupiter.api.Test
import org.loculus.backend.api.v0.groups.GroupManagementControllerClient
import org.loculus.backend.api.v0.groups.andGetGroupId
import org.loculus.backend.api.v0.submission.SubmissionControllerClient
import org.loculus.backend.api.v0.submission.SubmissionConvenienceClient
import org.loculus.backend.api.v0.submission.SubmitFiles
import org.loculus.backend.api.v0.submission.SubmitFiles.DefaultFiles
import org.loculus.backend.api.v0.submission.SubmitFiles.DefaultFiles.NUMBER_OF_SEQUENCES
import org.loculus.backend.service.maintenance.CleanUpAuxTableTask
import org.loculus.backend.service.scheduler.JOB_RUN_EVENT
import org.loculus.backend.testutil.DEFAULT_ORGANISM
import org.loculus.backend.testutil.DEFAULT_PIPELINE_VERSION
import org.loculus.backend.testutil.DEFAULT_USER_NAME
import org.loculus.backend.testutil.EndpointTest
import org.loculus.backend.types.DeleteSequenceScope
import org.springframework.beans.factory.annotation.Autowired
import org.springframework.test.web.servlet.result.MockMvcResultMatchers.status
import javax.sql.DataSource

private const val SUBMIT_ROUTE = "/{organism}/submit"
private const val EXTRACT_ROUTE = "/{organism}/extract-unprocessed-data"
private const val SUBMIT_PROCESSED_ROUTE = "/{organism}/submit-processed-data"
private const val APPROVE_ROUTE = "/{organism}/approve-processed-data"
private const val GET_SEQUENCES_ROUTE = "/{organism}/get-sequences"

@EndpointTest
class EventLogEndpointTest(
    @Autowired val submissionControllerClient: SubmissionControllerClient,
    @Autowired val convenienceClient: SubmissionConvenienceClient,
    @Autowired val groupManagementClient: GroupManagementControllerClient,
    @Autowired val cleanUpAuxTableTask: CleanUpAuxTableTask,
    @Autowired val eventLog: EventLog,
    @Autowired val pruneEventLogTask: PruneEventLogTask,
    @Autowired val dataSource: DataSource,
) {
    // Events of earlier tests may still be queued when the test extension truncates the tables.
    @BeforeEach
    fun discardEventsOfEarlierTests() {
        eventLog.flush()
        execute("truncate event_log")
    }

    @Test
    fun `WHEN a submission is rejected THEN records the attempt with phase and error`() {
        val groupId = groupManagementClient.createNewGroup().andGetGroupId()

        submissionControllerClient.submit(
            metadataFile = SubmitFiles.metadataFileWith(
                content = "submissionId\tfirstColumn\nSAMPLE_C\tvalue\nSAMPLE_C\totherValue",
            ),
            sequencesFile = DefaultFiles.sequencesFile,
            groupId = groupId,
        ).andExpect(status().isUnprocessableContent)

        val event = requests().single { it["route"] == SUBMIT_ROUTE }
        assertThat(event["method"], `is`("POST"))
        assertThat(event["http_status"], `is`(422))
        assertThat(event["outcome"], `is`(Outcome.CLIENT_ERROR))
        assertThat(event["organism"], `is`(DEFAULT_ORGANISM))
        assertThat(event["group_id"], `is`(groupId))
        assertThat(event["username"], `is`(DEFAULT_USER_NAME))
        assertThat(event["actor_role"], `is`(ActorRole.USER))
        assertThat(event["auth_method"], `is`("bearer"))
        assertThat(event["channel"], `is`("api"))
        assertThat(event["phase"], `is`("copy-to-aux-table"))
        assertThat(event["error_code"], `is`("DuplicateKeyException"))
        assertThat(event["error_class"], `is`("Metadata file contains at least one duplicate submissionId: <list>"))
        assertThat(event["error_message"], `is`("Metadata file contains at least one duplicate submissionId: SAMPLE_C"))
        assertThat(event["entry_count"], nullValue())
        assertThat(event["request_id"] as String?, not(nullValue()))
    }

    @Test
    fun `WHEN entries go from submission to release THEN records each step with counts`() {
        convenienceClient.prepareDefaultSequenceEntriesToApprovedForRelease()
        convenienceClient.extractUnprocessedData()
        convenienceClient.getSequenceEntries()

        val events = requests()

        val submit = events.single { it["route"] == SUBMIT_ROUTE }
        assertThat(submit["http_status"], `is`(200))
        assertThat(submit["entry_count"], `is`(NUMBER_OF_SEQUENCES))
        assertThat(submit["accessions_sample"] as List<*>, hasSize(minOf(NUMBER_OF_SEQUENCES, MAX_ACCESSIONS_SAMPLE)))
        assertThat(submit["error_class"], nullValue())

        val extract = events.single { it["route"] == EXTRACT_ROUTE }
        assertThat(extract["actor_role"], `is`(ActorRole.PREPROCESSING_PIPELINE))
        assertThat(extract["client_type"], `is`("pipeline"))
        assertThat(extract["channel"], `is`("internal"))
        assertThat(extract["pipeline_version"], `is`(DEFAULT_PIPELINE_VERSION))
        assertThat(extract["entry_count"], `is`(NUMBER_OF_SEQUENCES))
        assertThat(extract["bytes_out"] as Long, greaterThan(0L))

        val processed = events.single { it["route"] == SUBMIT_PROCESSED_ROUTE }
        assertThat(processed["entry_count"], `is`(NUMBER_OF_SEQUENCES))
        assertThat(processed["pipeline_version"], `is`(DEFAULT_PIPELINE_VERSION))
        assertThat(processed["details"] as Map<*, *>, hasKey("processing_results"))

        val approve = events.single { it["route"] == APPROVE_ROUTE }
        assertThat(approve["entry_count"], `is`(NUMBER_OF_SEQUENCES))

        val read = events.single { it["route"] == GET_SEQUENCES_ROUTE }
        assertThat(read["method"], `is`("GET"))
        assertThat(read["http_status"], `is`(200))
        assertThat(read["bytes_out"] as Long, greaterThan(0L))
    }

    @Test
    fun `WHEN a pipeline polls and gets nothing THEN records no event`() {
        convenienceClient.extractUnprocessedData()

        assertThat(requests().filter { it["route"] == EXTRACT_ROUTE }, empty())
    }

    @Test
    fun `WHEN a request has no valid token THEN records the rejection`() {
        submissionControllerClient.submit(
            DefaultFiles.metadataFile,
            DefaultFiles.sequencesFile,
            groupId = 1,
            jwt = null,
        )
            .andExpect(status().isUnauthorized)
        submissionControllerClient.submit(
            DefaultFiles.metadataFile,
            DefaultFiles.sequencesFile,
            groupId = 1,
            jwt = "invalid",
        )
            .andExpect(status().isUnauthorized)

        val events = requests()
        assertThat(events.map { it["http_status"] }, contains(401, 401))
        assertThat(events.map { it["auth_method"] }, contains("none", "bearer"))
        assertThat(events.map { it["actor_role"] }, contains(ActorRole.ANONYMOUS, ActorRole.ANONYMOUS))
    }

    @Test
    fun `WHEN processing finds errors THEN records each error with pipeline version and accession`() {
        val accessionVersions = convenienceClient.prepareDefaultSequenceEntriesToHasErrors()

        val errors = events("processing_error")
        assertThat(errors, hasSize(greaterThan(0)))
        val error = errors.first()
        assertThat(error["organism"], `is`(DEFAULT_ORGANISM))
        assertThat(error["pipeline_version"], `is`(DEFAULT_PIPELINE_VERSION))
        assertThat(error["error_message"] as String?, not(nullValue()))
        assertThat(error["error_class"] as String?, not(nullValue()))
        assertThat(
            (error["accessions_sample"] as List<*>).single(),
            `is`(accessionVersions.first().displayAccessionVersion()),
        )
    }

    @Test
    fun `WHEN entries are deleted THEN records the deletion per group`() {
        val accessionVersions = convenienceClient.prepareDefaultSequenceEntriesToHasErrors()
        submissionControllerClient.deleteSequenceEntries(
            scope = DeleteSequenceScope.ALL,
            accessionVersionsFilter = accessionVersions,
        )
            .andExpect(status().isOk)

        val deletion = events("entries_deleted").single()
        assertThat(deletion["entry_count"], `is`(NUMBER_OF_SEQUENCES))
        assertThat(deletion["details"] as Map<*, *>, hasEntry("with_errors", NUMBER_OF_SEQUENCES))
    }

    @Test
    fun `WHEN a scheduled job runs THEN records its run`() {
        cleanUpAuxTableTask.task()

        val run = events(JOB_RUN_EVENT).single()
        assertThat(run["outcome"], `is`(Outcome.SUCCESS))
        assertThat(run["details"] as Map<*, *>, hasEntry("job", "clean-up-aux-table"))
    }

    @Test
    fun `WHEN pruning THEN deletes only events older than the retention period`() {
        groupManagementClient.createNewGroup()
        eventLog.flush()
        execute("insert into event_log (occurred_at, event_type) values (now() - interval '10 days', 'old')")

        assertThat(pruneEventLogTask.pruneOlderThan(5), `is`(1))
        assertThat(requests(), hasSize(1))
    }

    private fun requests() = events(HTTP_REQUEST_EVENT)

    private fun events(type: String): List<Map<String, Any?>> {
        eventLog.flush()
        val objectMapper = jacksonObjectMapper()
        return dataSource.connection.use { connection ->
            connection.prepareStatement("select * from event_log where event_type = ? order by id").use { statement ->
                statement.setString(1, type)
                statement.executeQuery().use { rows ->
                    val columns = (1..rows.metaData.columnCount).map { rows.metaData.getColumnName(it) }
                    generateSequence {
                        if (!rows.next()) {
                            null
                        } else {
                            columns.associateWith { column ->
                                when (val value = rows.getObject(column)) {
                                    is java.sql.Array -> (value.array as Array<*>).toList()

                                    is org.postgresql.util.PGobject -> objectMapper.readValue(
                                        value.value,
                                        Map::class.java,
                                    )

                                    is Short -> value.toInt()

                                    else -> value
                                }
                            }
                        }
                    }.toList()
                }
            }
        }
    }

    private fun execute(sql: String) = dataSource.connection.use { it.createStatement().use { s -> s.execute(sql) } }
}
