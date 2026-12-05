package org.loculus.backend.log

import com.fasterxml.jackson.module.kotlin.jacksonObjectMapper
import io.micrometer.core.instrument.Counter
import io.micrometer.core.instrument.MeterRegistry
import jakarta.annotation.PreDestroy
import mu.KotlinLogging
import org.springframework.beans.factory.annotation.Value
import org.springframework.stereotype.Component
import java.sql.Connection
import java.sql.PreparedStatement
import java.sql.Timestamp
import java.sql.Types
import java.time.Instant
import java.util.concurrent.ArrayBlockingQueue
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicLong
import javax.sql.DataSource

private val log = KotlinLogging.logger {}

const val EVENT_LOG_TABLE_NAME = "event_log"
const val EVENT_LOG_ENABLED_PROPERTY = "loculus.event-log.enabled"
const val EVENT_LOG_RETENTION_DAYS_PROPERTY = "loculus.event-log.retention-days"
const val EVENT_LOG_QUEUE_CAPACITY_PROPERTY = "loculus.event-log.queue-capacity"
const val EVENT_LOG_BACKEND_VERSION_PROPERTY = "loculus.event-log.backend-version"

const val MAX_TEXT_LENGTH = 1000
const val MAX_ACCESSIONS_SAMPLE = 10
private const val MAX_BATCH_SIZE = 500
private const val INSERT_TIMEOUT_SECONDS = 10

object Outcome {
    const val SUCCESS = "success"
    const val CLIENT_ERROR = "client_error"
    const val SERVER_ERROR = "server_error"
    const val FAILURE = "failure"

    fun ofHttpStatus(status: Int) = when {
        status >= 500 -> SERVER_ERROR
        status >= 400 -> CLIENT_ERROR
        else -> SUCCESS
    }
}

object ActorRole {
    const val ANONYMOUS = "anonymous"
    const val USER = "user"
    const val SUPER_USER = "super_user"
    const val PREPROCESSING_PIPELINE = "preprocessing_pipeline"
    const val EXTERNAL_METADATA_UPDATER = "external_metadata_updater"
}

data class Event(
    val type: String,
    val occurredAt: Instant = Instant.now(),
    val outcome: String? = null,
    val requestId: String? = null,
    val method: String? = null,
    val route: String? = null,
    val httpStatus: Int? = null,
    val durationMs: Long? = null,
    val bytesIn: Long? = null,
    val bytesOut: Long? = null,
    val clientIp: String? = null,
    val clientType: String? = null,
    val clientProduct: String? = null,
    val clientVersion: String? = null,
    val channel: String? = null,
    val authMethod: String? = null,
    val actorRole: String? = null,
    val username: String? = null,
    val organism: String? = null,
    val groupId: Int? = null,
    val entryCount: Int? = null,
    val accessionsSample: List<String>? = null,
    val pipelineVersion: Long? = null,
    val phase: String? = null,
    val errorCode: String? = null,
    val errorClass: String? = null,
    val errorMessage: String? = null,
    val queryParams: Map<String, String>? = null,
    val details: Map<String, Any?> = emptyMap(),
)

/** Lets code outside Spring's reach, such as [SubmitterEvents], record events. */
object EventSink {
    @Volatile
    var eventLog: EventLog? = null

    fun record(event: Event) {
        eventLog?.record(event)
    }
}

/**
 * Writes events to the event_log table from a background thread that inserts in batches over its own connection.
 * [record] never throws and never waits for the database: when the queue is full or an insert fails,
 * the events are dropped and counted in `loculus.event_log.dropped`.
 */
@Component
class EventLog(
    private val dataSource: DataSource,
    meterRegistry: MeterRegistry,
    @Value("\${$EVENT_LOG_ENABLED_PROPERTY:true}") private val enabled: Boolean,
    @Value("\${$EVENT_LOG_QUEUE_CAPACITY_PROPERTY:10000}") queueCapacity: Int,
    @Value("\${$EVENT_LOG_BACKEND_VERSION_PROPERTY:}") private val backendVersion: String,
) {
    private val objectMapper = jacksonObjectMapper()
    private val backendInstance: String? = System.getenv("HOSTNAME")
    private val droppedEvents = Counter.builder("loculus.event_log.dropped").register(meterRegistry)
    private val writtenEvents = Counter.builder("loculus.event_log.written").register(meterRegistry)
    private val queue = ArrayBlockingQueue<Event>(queueCapacity)
    private val pending = AtomicLong()

    @Volatile
    private var running = true

    private val writer = Thread(::writeLoop, "event-log-writer").apply { isDaemon = true }

    init {
        if (enabled) {
            writer.start()
        }
        EventSink.eventLog = this
    }

    fun record(event: Event) {
        if (!enabled) {
            return
        }
        pending.incrementAndGet()
        if (!queue.offer(event)) {
            pending.decrementAndGet()
            droppedEvents.increment()
        }
    }

    /** Blocks until every event recorded before this call has been written or dropped. For tests. */
    fun flush() {
        val deadline = System.nanoTime() + TimeUnit.SECONDS.toNanos(30)
        while (pending.get() > 0 && System.nanoTime() < deadline) {
            Thread.sleep(5)
        }
    }

    @PreDestroy
    fun shutdown() {
        running = false
        if (writer.isAlive) {
            writer.join(TimeUnit.SECONDS.toMillis(5))
        }
    }

    private fun writeLoop() {
        while (running || queue.isNotEmpty()) {
            val first = queue.poll(200, TimeUnit.MILLISECONDS) ?: continue
            val batch = mutableListOf(first)
            queue.drainTo(batch, MAX_BATCH_SIZE - 1)
            try {
                insert(batch)
                writtenEvents.increment(batch.size.toDouble())
            } catch (e: Exception) {
                droppedEvents.increment(batch.size.toDouble())
                log.warn(e) { "Failed to write ${batch.size} events to $EVENT_LOG_TABLE_NAME" }
            } finally {
                pending.addAndGet(-batch.size.toLong())
            }
        }
    }

    private fun insert(events: List<Event>) {
        dataSource.connection.use { connection ->
            connection.autoCommit = true
            connection.prepareStatement(INSERT_SQL).use { statement ->
                statement.queryTimeout = INSERT_TIMEOUT_SECONDS
                for (event in events) {
                    bind(statement, connection, event)
                    statement.addBatch()
                }
                statement.executeBatch()
            }
        }
    }

    private fun bind(statement: PreparedStatement, connection: Connection, event: Event) {
        var index = 0
        fun text(value: String?) = statement.setString(++index, value?.take(MAX_TEXT_LENGTH))
        fun int(value: Int?) = statement.setObject(++index, value, Types.INTEGER)
        fun long(value: Long?) = statement.setObject(++index, value, Types.BIGINT)
        fun textArray(values: List<String>?) = statement.setArray(
            ++index,
            values?.let { list ->
                connection.createArrayOf("text", list.map { it.take(MAX_TEXT_LENGTH) }.toTypedArray())
            },
        )

        statement.setTimestamp(++index, Timestamp.from(event.occurredAt))
        text(event.type)
        text(event.outcome)
        text(event.requestId)
        text(event.method)
        text(event.route)
        statement.setObject(++index, event.httpStatus, Types.SMALLINT)
        int(event.durationMs?.coerceAtMost(Int.MAX_VALUE.toLong())?.toInt())
        long(event.bytesIn)
        long(event.bytesOut)
        text(event.clientIp)
        text(event.clientType)
        text(event.clientProduct)
        text(event.clientVersion)
        text(event.channel)
        text(event.authMethod)
        text(event.actorRole)
        text(event.username)
        text(event.organism)
        int(event.groupId)
        int(event.entryCount)
        textArray(event.accessionsSample?.take(MAX_ACCESSIONS_SAMPLE))
        long(event.pipelineVersion)
        text(event.phase)
        text(event.errorCode)
        text(event.errorClass)
        text(event.errorMessage)
        text(event.queryParams?.let { objectMapper.writeValueAsString(it) })
        text(backendVersion.ifBlank { null })
        text(backendInstance)
        text(objectMapper.writeValueAsString(event.details.mapValues { (_, value) -> truncate(value) }))
    }

    private fun truncate(value: Any?) = if (value is String) value.take(MAX_TEXT_LENGTH) else value

    private companion object {
        const val INSERT_SQL = """
            insert into $EVENT_LOG_TABLE_NAME (
                occurred_at, event_type, outcome, request_id, method, route, http_status, duration_ms,
                bytes_in, bytes_out, client_ip, client_type, client_product, client_version, channel, auth_method, actor_role,
                username, organism, group_id, entry_count, accessions_sample, pipeline_version, phase,
                error_code, error_class, error_message, query_params, backend_version, backend_instance, details
            ) values (
                ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?::jsonb, ?, ?, ?::jsonb
            )
        """
    }
}

/**
 * Turns an error message into a key that is the same for every occurrence of the same kind of error,
 * so that errors can be counted by kind. Quoted values, numbers and the lists of IDs that many messages
 * end with are replaced by placeholders.
 */
fun errorClassOf(message: String?): String? {
    if (message.isNullOrBlank()) {
        return null
    }
    return message
        .substringBefore("Full record:")
        .substringBefore("Row:")
        .replace(Regex("`[^`]*`"), "<v>")
        .replace(Regex("'[^']*'"), "<v>")
        .replace(Regex("\"[^\"]*\""), "<v>")
        .replace(
            Regex(
                "(duplicate [\\w ]+|column <v>|IDs|ids|names|uploads have not been completed|do not exist|expired): .*",
            ),
            "$1: <list>",
        )
        .replace(Regex("\\b\\d+\\b"), "<n>")
        .replace(Regex("\\s+"), " ")
        .trim()
        .take(200)
}

data class ClientInfo(val type: String, val product: String?, val version: String?, val channel: String)

private val WEBSITE_SERVER_PRODUCTS = setOf("node", "undici", "axios", "node-fetch")
private val CLI_PRODUCTS = setOf("loculus-cli", "python-httpx")
private val PIPELINE_ROLES = setOf(ActorRole.PREPROCESSING_PIPELINE, ActorRole.EXTERNAL_METADATA_UPDATER)

/**
 * Classifies the program that sent a request from its User-Agent and the caller's role.
 * The website's submission pages call the backend from the browser and its server side runs on Node,
 * so both count as the website channel. `python-httpx` is what the Loculus CLI sends.
 */
fun clientOf(userAgent: String?, actorRole: String?): ClientInfo {
    val firstToken = userAgent?.trim()?.substringBefore(' ')?.takeIf { it.isNotEmpty() }
    val product = firstToken?.substringBefore('/')?.lowercase()?.take(40)
    val version = firstToken?.substringAfter('/', "")?.takeIf { it.isNotEmpty() }?.take(40)
    val type = when {
        actorRole in PIPELINE_ROLES -> "pipeline"
        userAgent == null || product == null -> "unknown"
        userAgent.startsWith("Mozilla/") -> "browser"
        product in WEBSITE_SERVER_PRODUCTS -> "website_server"
        product in CLI_PRODUCTS -> "cli"
        else -> "script"
    }
    val channel = when (type) {
        "browser", "website_server" -> "website"
        "pipeline" -> "internal"
        else -> "api"
    }
    return when (type) {
        "browser" -> ClientInfo(type, browserName(userAgent!!), null, channel)
        else -> ClientInfo(type, product, version, channel)
    }
}

private fun browserName(userAgent: String) = when {
    "Edg/" in userAgent -> "edge"
    "Firefox/" in userAgent -> "firefox"
    "Chrome/" in userAgent -> "chrome"
    "Safari/" in userAgent -> "safari"
    else -> "other"
}
