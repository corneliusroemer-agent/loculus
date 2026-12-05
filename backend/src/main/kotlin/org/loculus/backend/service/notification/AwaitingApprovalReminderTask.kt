package org.loculus.backend.service.notification

import kotlinx.datetime.DateTimeUnit
import kotlinx.datetime.minus
import kotlinx.datetime.toLocalDateTime
import mu.KotlinLogging
import org.loculus.backend.config.AWAITING_APPROVAL_REMINDER_ENABLED_VALUE
import org.loculus.backend.config.BackendSpringProperty
import org.loculus.backend.service.KeycloakAdapter
import org.loculus.backend.service.scheduler.TaskLock
import org.loculus.backend.utils.DateProvider
import org.springframework.beans.factory.annotation.Value
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty
import org.springframework.scheduling.annotation.Scheduled
import org.springframework.stereotype.Component
import java.util.concurrent.TimeUnit
import kotlin.time.Instant

private val log = KotlinLogging.logger {}

const val AWAITING_APPROVAL_REMINDER_TASK_NAME = "awaiting-approval-reminder"

@Component
@ConditionalOnProperty(
    BackendSpringProperty.AWAITING_APPROVAL_REMINDER_ENABLED,
    havingValue = AWAITING_APPROVAL_REMINDER_ENABLED_VALUE,
)
class AwaitingApprovalReminderTask(
    private val databaseService: NotificationDatabaseService,
    private val emailService: AwaitingApprovalEmailService,
    private val keycloakAdapter: KeycloakAdapter,
    private val dateProvider: DateProvider,
    @Value("\${${BackendSpringProperty.AWAITING_APPROVAL_REMINDER_MIN_AGE_HOURS}}") private val minAgeHours: Long,
    @Value("\${${BackendSpringProperty.AWAITING_APPROVAL_REMINDER_PERIOD_DAYS}}") private val periodDays: Long,
) {
    @Scheduled(
        fixedDelayString = "\${${BackendSpringProperty.AWAITING_APPROVAL_REMINDER_RUN_EVERY_SECONDS}}",
        timeUnit = TimeUnit.SECONDS,
    )
    @TaskLock(
        name = AWAITING_APPROVAL_REMINDER_TASK_NAME,
        intervalString = "\${${BackendSpringProperty.AWAITING_APPROVAL_REMINDER_RUN_EVERY_SECONDS}}",
    )
    fun task() = sendReminders(dateProvider.getCurrentInstant())

    fun sendReminders(now: Instant) {
        val processedBefore = now.minus(minAgeHours, DateTimeUnit.HOUR, DateProvider.timeZone)
            .toLocalDateTime(DateProvider.timeZone)
        val digests = databaseService.getEntriesAwaitingApproval(processedBefore)
            .groupBy { it.submitter }
            .map { (username, items) -> AwaitingApprovalDigest(username, items) }
        if (digests.isEmpty()) return

        val periodBucket = now.toLocalDateTime(DateProvider.timeZone).date.toEpochDays() / periodDays
        digests.forEach { digest -> sendReminder(digest, periodBucket, now) }
    }

    private fun sendReminder(digest: AwaitingApprovalDigest, periodBucket: Long, now: Instant) {
        val username = digest.username
        try {
            if (!databaseService.isEnabled(username, NotificationKind.AWAITING_APPROVAL)) return
            val recipientEmail = getUserEmail(username)
            val dedupeKey = "${NotificationKind.AWAITING_APPROVAL.key}:$username:$periodBucket"
            // Logged before sending (at-most-once): a duplicate reminder is worse than a missed one.
            val isFirstInPeriod = databaseService.tryLogNotification(
                username = username,
                kind = NotificationKind.AWAITING_APPROVAL,
                dedupeKey = dedupeKey,
                now = now.toLocalDateTime(DateProvider.timeZone),
            )
            if (!isFirstInPeriod) return
            emailService.send(recipientEmail, digest)
            log.info { "Sent awaiting-approval reminder for ${digest.totalCount} sequence(s) to $username" }
        } catch (exception: Exception) {
            log.error(exception) { "Failed to send awaiting-approval reminder to $username" }
        }
    }

    private fun getUserEmail(username: String): String {
        val user = keycloakAdapter.getUsersWithName(username).singleOrNull { it.username == username }
            ?: throw IllegalStateException("Could not find exactly one Keycloak user named '$username'")
        val email = user.email?.trim()?.takeIf { it.isNotEmpty() }
            ?: throw IllegalStateException("Keycloak user '$username' does not have an email address")
        parseSingleInternetAddress(email)
            ?: throw IllegalStateException("Keycloak user '$username' does not have a valid email address")
        return email
    }
}
