package org.loculus.backend.service.notification

import com.ninjasquad.springmockk.MockkBean
import io.mockk.every
import jakarta.mail.Message
import jakarta.mail.Session
import jakarta.mail.internet.MimeMessage
import org.hamcrest.MatcherAssert.assertThat
import org.hamcrest.Matchers.containsString
import org.hamcrest.Matchers.empty
import org.hamcrest.Matchers.equalTo
import org.hamcrest.Matchers.hasSize
import org.junit.jupiter.api.BeforeEach
import org.junit.jupiter.api.Test
import org.keycloak.representations.idm.UserRepresentation
import org.loculus.backend.api.v0.submission.SubmissionConvenienceClient
import org.loculus.backend.config.BackendSpringProperty
import org.loculus.backend.service.KeycloakAdapter
import org.loculus.backend.testutil.ALTERNATIVE_DEFAULT_USER_NAME
import org.loculus.backend.testutil.DEFAULT_USER_NAME
import org.loculus.backend.testutil.EndpointTest
import org.loculus.backend.testutil.generateJwtFor
import org.loculus.backend.testutil.jwtForDefaultUser
import org.loculus.backend.testutil.withAuth
import org.loculus.backend.types.Status
import org.springframework.beans.factory.annotation.Autowired
import org.springframework.http.MediaType
import org.springframework.mail.javamail.JavaMailSender
import org.springframework.test.web.servlet.MockMvc
import org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get
import org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put
import org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath
import org.springframework.test.web.servlet.result.MockMvcResultMatchers.status
import java.util.Properties
import kotlin.time.Clock
import kotlin.time.Duration.Companion.days

private const val THIRD_USER_NAME = "testuser3"

@EndpointTest(
    properties = [
        "${BackendSpringProperty.AWAITING_APPROVAL_REMINDER_ENABLED}=true",
        "${BackendSpringProperty.AWAITING_APPROVAL_REMINDER_RUN_EVERY_SECONDS}=36000",
        "${BackendSpringProperty.NOTIFICATIONS_FROM}=noreply@loculus.org",
    ],
)
class AwaitingApprovalReminderTaskTest(
    @Autowired private val convenienceClient: SubmissionConvenienceClient,
    @Autowired private val task: AwaitingApprovalReminderTask,
    @Autowired private val databaseService: NotificationDatabaseService,
    @Autowired private val mockMvc: MockMvc,
) {
    @MockkBean
    lateinit var mailSender: JavaMailSender

    @MockkBean
    lateinit var keycloakAdapter: KeycloakAdapter

    private val sent = mutableListOf<MimeMessage>()

    @BeforeEach
    fun setup() {
        sent.clear()
        every { keycloakAdapter.getUsersWithName(any()) } answers {
            val name = firstArg<String>()
            listOf(
                UserRepresentation().apply {
                    username = name
                    email = "$name@example.com"
                },
            )
        }
        every { mailSender.createMimeMessage() } answers { MimeMessage(Session.getInstance(Properties())) }
        every { mailSender.send(any<MimeMessage>()) } answers { sent += firstArg<MimeMessage>() }
    }

    @Test
    fun `GIVEN entries awaiting approval older than min age THEN exactly one reminder per period`() {
        val awaiting = convenienceClient.prepareDataTo(Status.PROCESSED)
        val later = Clock.System.now() + 2.days

        task.sendReminders(later)

        assertThat(sent, hasSize(1))
        val message = sent.single()
        assertThat(
            message.getRecipients(Message.RecipientType.TO).single().toString(),
            equalTo("$DEFAULT_USER_NAME@example.com"),
        )
        assertThat(message.subject, containsString("${awaiting.size} sequences are awaiting your approval"))
        assertThat(message.content.toString(), containsString("/submission/"))

        task.sendReminders(later)
        assertThat(sent, hasSize(1))
    }

    @Test
    fun `GIVEN entries younger than min age THEN no reminder`() {
        convenienceClient.prepareDataTo(Status.PROCESSED)

        task.sendReminders(Clock.System.now())

        assertThat(sent, empty())
    }

    @Test
    fun `GIVEN an opted-out user THEN no reminder`() {
        convenienceClient.prepareDataTo(Status.PROCESSED)
        databaseService.setPreferences(DEFAULT_USER_NAME, mapOf(NotificationKind.AWAITING_APPROVAL to false))

        task.sendReminders(Clock.System.now() + 2.days)

        assertThat(sent, empty())
    }

    @Test
    fun `GIVEN entries with errors or already released THEN they are not counted`() {
        convenienceClient.prepareDataTo(Status.PROCESSED, errors = true, username = ALTERNATIVE_DEFAULT_USER_NAME)
        convenienceClient.prepareDataTo(Status.APPROVED_FOR_RELEASE, username = THIRD_USER_NAME)

        task.sendReminders(Clock.System.now() + 2.days)

        assertThat(sent, empty())
    }

    @Test
    fun `preferences default to enabled and can be turned off via the API`() {
        mockMvc.perform(get("/notification-preferences").withAuth(jwtForDefaultUser))
            .andExpect(status().isOk)
            .andExpect(jsonPath("\$.awaiting-approval").value(true))

        mockMvc.perform(
            put("/notification-preferences")
                .withAuth(jwtForDefaultUser)
                .contentType(MediaType.APPLICATION_JSON)
                .content("""{"awaiting-approval": false}"""),
        )
            .andExpect(status().isOk)
            .andExpect(jsonPath("\$.awaiting-approval").value(false))

        mockMvc.perform(get("/notification-preferences").withAuth(jwtForDefaultUser))
            .andExpect(jsonPath("\$.awaiting-approval").value(false))
        mockMvc.perform(get("/notification-preferences").withAuth(generateJwtFor(ALTERNATIVE_DEFAULT_USER_NAME)))
            .andExpect(jsonPath("\$.awaiting-approval").value(true))
        assertThat(databaseService.isEnabled(DEFAULT_USER_NAME, NotificationKind.AWAITING_APPROVAL), equalTo(false))
    }

    @Test
    fun `unknown notification kind is rejected`() {
        mockMvc.perform(
            put("/notification-preferences")
                .withAuth(jwtForDefaultUser)
                .contentType(MediaType.APPLICATION_JSON)
                .content("""{"nope": false}"""),
        )
            .andExpect(status().isUnprocessableContent)
    }

    @Test
    fun `preferences require authentication`() {
        mockMvc.perform(get("/notification-preferences"))
            .andExpect(status().isUnauthorized)
    }
}
