package org.loculus.backend.log

import org.loculus.backend.types.AccessionVersionInterface
import org.loculus.backend.types.PreprocessingAnnotation
import org.slf4j.LoggerFactory
import org.slf4j.MDC
import org.springframework.transaction.support.TransactionSynchronization
import org.springframework.transaction.support.TransactionSynchronizationManager

private const val EVENT_KEY = "submitter_event"
private const val GROUP_ID_KEY = "group_id"
private const val MAX_VALUE_LENGTH = 1000

object SubmitterEvents {
    private val log = LoggerFactory.getLogger(SubmitterEvents::class.java)

    fun processingError(
        accessionVersion: AccessionVersionInterface,
        groupId: Int,
        pipelineVersion: Long,
        error: PreprocessingAnnotation,
    ) = processingAnnotation("processing_error", accessionVersion, groupId, pipelineVersion, error)

    fun processingWarning(
        accessionVersion: AccessionVersionInterface,
        groupId: Int,
        pipelineVersion: Long,
        warning: PreprocessingAnnotation,
    ) = processingAnnotation("processing_warning", accessionVersion, groupId, pipelineVersion, warning)

    fun entriesDeleted(groupId: Int, entries: Int, withErrors: Int, withWarningsOnly: Int) = afterCommit {
        log.atInfo()
            .addKeyValue(EVENT_KEY, "entries_deleted")
            .addKeyValue(GROUP_ID_KEY, groupId)
            .addKeyValue("entries", entries)
            .addKeyValue("with_errors", withErrors)
            .addKeyValue("with_warnings_only", withWarningsOnly)
            .log("entries deleted")
        EventSink.record(
            Event(
                type = "entries_deleted",
                outcome = Outcome.SUCCESS,
                requestId = MDC.get(REQUEST_ID_MDC_KEY),
                organism = MDC.get(ORGANISM_MDC_KEY),
                groupId = groupId,
                entryCount = entries,
                details = mapOf("with_errors" to withErrors, "with_warnings_only" to withWarningsOnly),
            ),
        )
    }

    private fun processingAnnotation(
        event: String,
        accessionVersion: AccessionVersionInterface,
        groupId: Int,
        pipelineVersion: Long,
        annotation: PreprocessingAnnotation,
    ) = afterCommit {
        log.atInfo()
            .addKeyValue(EVENT_KEY, event)
            .addKeyValue(GROUP_ID_KEY, groupId)
            .addKeyValue("accession_version", accessionVersion.displayAccessionVersion())
            .addKeyValue("pipeline_version", pipelineVersion)
            .addKeyValue("fields", annotation.unprocessedFields.joinToString(",") { it.name }.take(MAX_VALUE_LENGTH))
            .log(annotation.message.take(MAX_VALUE_LENGTH))
        EventSink.record(
            Event(
                type = event,
                outcome = Outcome.SUCCESS,
                requestId = MDC.get(REQUEST_ID_MDC_KEY),
                organism = MDC.get(ORGANISM_MDC_KEY),
                groupId = groupId,
                entryCount = 1,
                accessionsSample = listOf(accessionVersion.displayAccessionVersion()),
                pipelineVersion = pipelineVersion,
                errorClass = errorClassOf(annotation.message),
                errorMessage = annotation.message,
                details = mapOf(
                    "unprocessed_fields" to annotation.unprocessedFields.map { it.name },
                    "processed_fields" to annotation.processedFields.map { it.name },
                ),
            ),
        )
    }

    private fun afterCommit(logEvent: () -> Unit) {
        if (!TransactionSynchronizationManager.isSynchronizationActive()) {
            logEvent()
            return
        }
        TransactionSynchronizationManager.registerSynchronization(
            object : TransactionSynchronization {
                override fun afterCommit() = logEvent()
            },
        )
    }
}
