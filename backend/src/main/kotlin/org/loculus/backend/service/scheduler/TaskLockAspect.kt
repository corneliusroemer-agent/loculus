package org.loculus.backend.service.scheduler

import org.aspectj.lang.ProceedingJoinPoint
import org.aspectj.lang.annotation.Around
import org.aspectj.lang.annotation.Aspect
import org.loculus.backend.log.Event
import org.loculus.backend.log.EventLog
import org.loculus.backend.log.Outcome
import org.loculus.backend.log.errorClassOf
import org.springframework.context.EmbeddedValueResolverAware
import org.springframework.stereotype.Component
import org.springframework.util.StringValueResolver
import java.time.Instant

const val JOB_RUN_EVENT = "job_run"
private const val FREQUENT_JOB_INTERVAL_SECONDS = 300L
private const val SLOW_JOB_MILLISECONDS = 1000L

@Aspect
@Component
class TaskLockAspect(private val taskLockService: TaskLockService, private val eventLog: EventLog) :
    EmbeddedValueResolverAware {
    private lateinit var embeddedValueResolver: StringValueResolver

    override fun setEmbeddedValueResolver(resolver: StringValueResolver) {
        embeddedValueResolver = resolver
    }

    @Around(value = "@annotation(taskLock)", argNames = "joinPoint,taskLock")
    fun lockTask(joinPoint: ProceedingJoinPoint, taskLock: TaskLock): Any? {
        val intervalSeconds = taskLock.timeUnit.toSeconds(resolveInterval(taskLock))
        if (!taskLockService.acquireLock(taskLock.name, frequencyIntervalSeconds = intervalSeconds)) return null

        val startedAt = Instant.now()
        val startNanos = System.nanoTime()
        var failure: Throwable? = null
        try {
            return joinPoint.proceed()
        } catch (e: Throwable) {
            failure = e
            throw e
        } finally {
            taskLockService.releaseLock(taskLock.name, frequencyIntervalSeconds = intervalSeconds)
            recordJobRun(taskLock.name, intervalSeconds, startedAt, System.nanoTime() - startNanos, failure)
        }
    }

    // Jobs that run every few seconds are recorded only when they fail or take a while.
    private fun recordJobRun(
        name: String,
        intervalSeconds: Long,
        startedAt: Instant,
        durationNanos: Long,
        failure: Throwable?,
    ) {
        val durationMs = durationNanos / 1_000_000
        if (failure == null && intervalSeconds < FREQUENT_JOB_INTERVAL_SECONDS && durationMs < SLOW_JOB_MILLISECONDS) {
            return
        }
        eventLog.record(
            Event(
                type = JOB_RUN_EVENT,
                occurredAt = startedAt,
                outcome = if (failure == null) Outcome.SUCCESS else Outcome.FAILURE,
                durationMs = durationMs,
                errorCode = failure?.javaClass?.simpleName,
                errorClass = failure?.let { errorClassOf(it.message) },
                errorMessage = failure?.message,
                details = mapOf("job" to name, "interval_seconds" to intervalSeconds),
            ),
        )
    }

    private fun resolveInterval(taskLock: TaskLock): Long {
        val resolvedInterval = embeddedValueResolver.resolveStringValue(taskLock.intervalString)
            ?: throw IllegalArgumentException("Could not resolve lock interval for task '${taskLock.name}'")

        return resolvedInterval.toLongOrNull()
            ?: throw IllegalArgumentException(
                "Lock interval for task '${taskLock.name}' must resolve to a whole number, but was '$resolvedInterval'",
            )
    }
}
