package org.loculus.backend.service.notification

import io.mockk.every
import io.mockk.justRun
import io.mockk.mockk
import io.mockk.verify
import jakarta.mail.Message
import jakarta.mail.Session
import jakarta.mail.internet.MimeMessage
import org.hamcrest.MatcherAssert.assertThat
import org.hamcrest.Matchers.containsString
import org.hamcrest.Matchers.equalTo
import org.junit.jupiter.api.Test
import org.junit.jupiter.api.assertThrows
import org.loculus.backend.config.BackendConfig
import org.springframework.mail.javamail.JavaMailSender
import java.util.Properties

class AwaitingApprovalEmailServiceTest {
    private val mailSender = mockk<JavaMailSender>()
    private val backendConfig = mockk<BackendConfig>().also {
        every { it.websiteUrl } returns "https://loculus.example"
    }
    private val service = AwaitingApprovalEmailService(
        mailSender = mailSender,
        backendConfig = backendConfig,
        from = "noreply@loculus.org",
        replyTo = "support@loculus.org",
        periodDays = 7,
    )

    @Test
    fun `digest lists counts per group and organism with review links and opt-out note`() {
        val message = MimeMessage(Session.getInstance(Properties()))
        every { mailSender.createMimeMessage() } returns message
        justRun { mailSender.send(message) }

        service.send(
            "submitter@example.com",
            AwaitingApprovalDigest(
                username = "alice",
                items = listOf(
                    AwaitingApprovalCount("alice", 1, "Lab A", "ebola", 3),
                    AwaitingApprovalCount("alice", 2, "Lab B", "mpox", 1),
                ),
            ),
        )

        verify(exactly = 1) { mailSender.send(message) }
        assertThat(
            message.getRecipients(Message.RecipientType.TO).single().toString(),
            equalTo("submitter@example.com"),
        )
        assertThat(message.from.single().toString(), equalTo("noreply@loculus.org"))
        assertThat(message.replyTo.single().toString(), equalTo("support@loculus.org"))
        assertThat(message.subject, equalTo("Loculus: 4 sequences are awaiting your approval"))
        assertThat(message.getHeader("List-Unsubscribe").single(), equalTo("<https://loculus.example/user>"))
        val body = message.content.toString()
        assertThat(body, containsString("Hello alice,"))
        assertThat(body, containsString("Lab A / ebola: 3 sequences"))
        assertThat(body, containsString("Lab B / mpox: 1 sequence\n"))
        assertThat(body, containsString("https://loculus.example/ebola/submission/1/review"))
        assertThat(body, containsString("https://loculus.example/mpox/submission/2/review"))
        assertThat(body, containsString("at most once every 7 days"))
        assertThat(body, containsString("https://loculus.example/user"))
    }

    @Test
    fun `singular subject for one sequence`() {
        val digest = AwaitingApprovalDigest("bob", listOf(AwaitingApprovalCount("bob", 1, "Lab", "ebola", 1)))
        assertThat(service.buildSubject(digest), equalTo("Loculus: 1 sequence is awaiting your approval"))
    }

    @Test
    fun `refuses to send an empty digest`() {
        assertThrows<IllegalArgumentException> {
            service.send("a@example.com", AwaitingApprovalDigest("a", emptyList()))
        }
    }

    @Test
    fun `rejects an invalid from address`() {
        assertThrows<IllegalArgumentException> {
            AwaitingApprovalEmailService(mailSender, backendConfig, from = "", replyTo = "", periodDays = 7)
        }
    }
}
