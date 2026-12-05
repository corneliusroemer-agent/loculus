package org.loculus.backend.config

import mu.KotlinLogging
import org.flywaydb.core.Flyway
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty
import org.springframework.boot.health.contributor.Health
import org.springframework.boot.health.contributor.HealthIndicator
import org.springframework.stereotype.Component
import java.sql.SQLException
import javax.sql.DataSource

private val log = KotlinLogging.logger {}

const val LIVENESS_REQUIRES_SCHEMA_PROPERTY = "loculus.liveness-requires-schema"

/**
 * Reports DOWN when the database has lost its schema (no Flyway history table), so that a liveness probe
 * that includes this indicator restarts the backend, which then reruns the migrations on startup.
 *
 * Meant only for throwaway development databases without a volume (previews, local clusters), where the
 * database pod can come back empty while the backend keeps running. A database that cannot be reached is
 * reported UP: restarting the backend does not help with that, and the backend recovers by itself
 * once the database is back.
 */
@Component("databaseSchema")
@ConditionalOnProperty(name = [LIVENESS_REQUIRES_SCHEMA_PROPERTY], havingValue = "true")
class DatabaseSchemaHealthIndicator(private val dataSource: DataSource, flyway: Flyway) : HealthIndicator {
    private val historyTable = flyway.configuration.defaultSchema
        ?.let { "\"$it\".\"${flyway.configuration.table}\"" }
        ?: "\"${flyway.configuration.table}\""

    override fun health(): Health {
        val tableExists = try {
            dataSource.connection.use { connection ->
                connection.prepareStatement("select to_regclass(?) is not null").use { statement ->
                    statement.queryTimeout = QUERY_TIMEOUT_SECONDS
                    statement.setString(1, historyTable)
                    statement.executeQuery().use { it.next() && it.getBoolean(1) }
                }
            }
        } catch (e: SQLException) {
            log.warn { "Could not check for $historyTable: ${e.message}" }
            return Health.up().withDetail("schema", "unknown: database not reachable").build()
        }

        if (!tableExists) {
            log.error { "$historyTable is missing: the database was reset after startup, reporting DOWN" }
            return Health.down().withDetail("schema", "missing: $historyTable does not exist").build()
        }
        return Health.up().withDetail("schema", "present").build()
    }

    private companion object {
        const val QUERY_TIMEOUT_SECONDS = 2
    }
}
