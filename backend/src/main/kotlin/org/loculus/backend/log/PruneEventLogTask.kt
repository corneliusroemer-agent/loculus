package org.loculus.backend.log

import mu.KotlinLogging
import org.loculus.backend.service.scheduler.TaskLock
import org.springframework.beans.factory.annotation.Value
import org.springframework.scheduling.annotation.Scheduled
import org.springframework.stereotype.Component
import java.util.concurrent.TimeUnit
import javax.sql.DataSource

private val log = KotlinLogging.logger {}

const val PRUNE_EVENT_LOG_TASK_NAME = "prune-event-log"
const val PRUNE_EVENT_LOG_RUN_EVERY_HOURS_PROPERTY = "loculus.event-log.prune-every-hours"

@Component
class PruneEventLogTask(
    private val dataSource: DataSource,
    @Value("\${$EVENT_LOG_RETENTION_DAYS_PROPERTY}") private val retentionDays: Int,
) {
    @Scheduled(
        initialDelay = 1,
        fixedRateString = "\${$PRUNE_EVENT_LOG_RUN_EVERY_HOURS_PROPERTY}",
        timeUnit = TimeUnit.HOURS,
    )
    @TaskLock(
        name = PRUNE_EVENT_LOG_TASK_NAME,
        intervalString = "\${$PRUNE_EVENT_LOG_RUN_EVERY_HOURS_PROPERTY}",
        timeUnit = TimeUnit.HOURS,
    )
    fun task() {
        val deleted = pruneOlderThan(retentionDays)
        if (deleted > 0) {
            log.info { "Deleted $deleted $EVENT_LOG_TABLE_NAME rows older than $retentionDays days" }
        }
    }

    fun pruneOlderThan(days: Int): Int = dataSource.connection.use { connection ->
        connection.autoCommit = true
        connection.prepareStatement(
            "delete from $EVENT_LOG_TABLE_NAME where occurred_at < now() - (? * interval '1 day')",
        ).use { statement ->
            statement.setInt(1, days)
            statement.executeUpdate()
        }
    }
}
