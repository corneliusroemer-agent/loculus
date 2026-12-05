package org.loculus.backend.service.notification

import jakarta.mail.internet.AddressException
import jakarta.mail.internet.InternetAddress
import org.loculus.backend.config.AWAITING_APPROVAL_REMINDER_ENABLED_VALUE
import org.loculus.backend.config.BackendConfig
import org.loculus.backend.config.BackendSpringProperty
import org.springframework.beans.factory.annotation.Value
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty
import org.springframework.mail.javamail.JavaMailSender
import org.springframework.mail.javamail.MimeMessageHelper
import org.springframework.stereotype.Service
import java.nio.charset.StandardCharsets

data class AwaitingApprovalDigest(val username: String, val items: List<AwaitingApprovalCount>) {
    val totalCount: Long get() = items.sumOf { it.count }
}

@Service
@ConditionalOnProperty(
    BackendSpringProperty.AWAITING_APPROVAL_REMINDER_ENABLED,
    havingValue = AWAITING_APPROVAL_REMINDER_ENABLED_VALUE,
)
class AwaitingApprovalEmailService(
    private val mailSender: JavaMailSender,
    private val backendConfig: BackendConfig,
    @Value("\${${BackendSpringProperty.NOTIFICATIONS_FROM}}") private val from: String,
    @Value("\${${BackendSpringProperty.NOTIFICATIONS_REPLY_TO}}") private val replyTo: String,
    @Value("\${${BackendSpringProperty.AWAITING_APPROVAL_REMINDER_PERIOD_DAYS}}") private val periodDays: Long,
) {
    init {
        require(parseSingleInternetAddress(from) != null) { "${BackendSpringProperty.NOTIFICATIONS_FROM} is invalid" }
        require(replyTo.isBlank() || parseSingleInternetAddress(replyTo) != null) {
            "${BackendSpringProperty.NOTIFICATIONS_REPLY_TO} is invalid"
        }
    }

    fun send(recipientEmail: String, digest: AwaitingApprovalDigest) {
        require(digest.totalCount > 0) { "Cannot send an empty awaiting-approval reminder" }
        val message = mailSender.createMimeMessage()
        val helper = MimeMessageHelper(message, false, StandardCharsets.UTF_8.name())
        helper.setFrom(from)
        helper.setTo(recipientEmail)
        if (replyTo.isNotBlank()) helper.setReplyTo(replyTo)
        helper.setSubject(buildSubject(digest))
        helper.setText(buildBody(digest), false)
        message.setHeader("List-Unsubscribe", "<${backendConfig.websiteUrl}/user>")
        mailSender.send(message)
    }

    fun buildSubject(digest: AwaitingApprovalDigest): String {
        val count = digest.totalCount
        val word = if (count == 1L) "sequence is" else "sequences are"
        return "Loculus: $count $word awaiting your approval"
    }

    fun buildBody(digest: AwaitingApprovalDigest): String {
        val websiteUrl = backendConfig.websiteUrl
        val lines = mutableListOf(
            "Hello ${digest.username},",
            "",
            "You submitted sequences that were processed successfully but have not been released yet.",
            "They will not become public until someone in the group reviews and approves them.",
            "",
        )
        digest.items.forEach {
            val word = if (it.count == 1L) "sequence" else "sequences"
            lines += "${it.groupName} / ${it.organism}: ${it.count} $word"
            lines += "  Review and approve: $websiteUrl/${it.organism}/submission/${it.groupId}/review"
        }
        lines += ""
        lines += "You receive this reminder at most once every $periodDays days while sequences are waiting."
        lines += "To stop these reminders, turn off \"${NotificationKind.AWAITING_APPROVAL.key}\" " +
            "notifications in your account: $websiteUrl/user"
        return lines.joinToString("\n")
    }
}

/** Parses [value] as exactly one valid email address, returning null if it is blank, malformed, or a list. */
internal fun parseSingleInternetAddress(value: String): InternetAddress? = try {
    InternetAddress.parse(value, true).singleOrNull()?.also { it.validate() }
} catch (_: AddressException) {
    null
}
