package org.loculus.backend.service.notification

import kotlinx.datetime.LocalDateTime
import org.jetbrains.exposed.v1.core.Table
import org.jetbrains.exposed.v1.core.and
import org.jetbrains.exposed.v1.core.eq
import org.jetbrains.exposed.v1.datetime.KotlinLocalDateTimeColumnType
import org.jetbrains.exposed.v1.datetime.datetime
import org.jetbrains.exposed.v1.jdbc.insertIgnore
import org.jetbrains.exposed.v1.jdbc.select
import org.jetbrains.exposed.v1.jdbc.transactions.transaction
import org.jetbrains.exposed.v1.jdbc.upsert
import org.loculus.backend.service.groupmanagement.GROUPS_TABLE_NAME
import org.loculus.backend.service.submission.SEQUENCE_ENTRIES_VIEW_NAME
import org.loculus.backend.types.ProcessingResult
import org.loculus.backend.types.Status
import org.springframework.stereotype.Service

const val SENT_NOTIFICATIONS_LOG_TABLE_NAME = "sent_notifications_log"
const val USER_NOTIFICATION_PREFERENCES_TABLE_NAME = "user_notification_preferences"

enum class NotificationKind(val key: String) {
    AWAITING_APPROVAL("awaiting-approval"),
}

object SentNotificationsLogTable : Table(SENT_NOTIFICATIONS_LOG_TABLE_NAME) {
    val usernameColumn = text("username")
    val kindColumn = text("kind")
    val dedupeKeyColumn = text("dedupe_key")
    val sentAtColumn = datetime("sent_at")

    override val primaryKey = PrimaryKey(kindColumn, dedupeKeyColumn)
}

object UserNotificationPreferencesTable : Table(USER_NOTIFICATION_PREFERENCES_TABLE_NAME) {
    val usernameColumn = text("username")
    val kindColumn = text("kind")
    val enabledColumn = bool("enabled")

    override val primaryKey = PrimaryKey(usernameColumn, kindColumn)
}

data class AwaitingApprovalCount(
    val submitter: String,
    val groupId: Int,
    val groupName: String,
    val organism: String,
    val count: Long,
)

@Service
class NotificationDatabaseService {
    fun getPreferences(username: String): Map<String, Boolean> = transaction {
        val stored = UserNotificationPreferencesTable
            .select(UserNotificationPreferencesTable.kindColumn, UserNotificationPreferencesTable.enabledColumn)
            .where { UserNotificationPreferencesTable.usernameColumn eq username }
            .associate {
                it[UserNotificationPreferencesTable.kindColumn] to it[UserNotificationPreferencesTable.enabledColumn]
            }
        NotificationKind.entries.associate { it.key to (stored[it.key] ?: true) }
    }

    fun setPreferences(username: String, preferences: Map<NotificationKind, Boolean>) = transaction {
        preferences.forEach { (kind, enabled) ->
            UserNotificationPreferencesTable.upsert {
                it[usernameColumn] = username
                it[kindColumn] = kind.key
                it[enabledColumn] = enabled
            }
        }
    }

    fun isEnabled(username: String, kind: NotificationKind): Boolean = transaction {
        UserNotificationPreferencesTable
            .select(UserNotificationPreferencesTable.enabledColumn)
            .where {
                (UserNotificationPreferencesTable.usernameColumn eq username) and
                    (UserNotificationPreferencesTable.kindColumn eq kind.key)
            }
            .singleOrNull()
            ?.get(UserNotificationPreferencesTable.enabledColumn)
            ?: true
    }

    /** Returns false if a notification with this key was already logged. */
    fun tryLogNotification(username: String, kind: NotificationKind, dedupeKey: String, now: LocalDateTime): Boolean =
        transaction {
            SentNotificationsLogTable.insertIgnore {
                it[usernameColumn] = username
                it[kindColumn] = kind.key
                it[dedupeKeyColumn] = dedupeKey
                it[sentAtColumn] = now
            }.insertedCount > 0
        }

    fun getEntriesAwaitingApproval(processedBefore: LocalDateTime): List<AwaitingApprovalCount> = transaction {
        exec(
            """
            SELECT v.submitter, v.group_id, g.group_name, v.organism, count(*)
            FROM $SEQUENCE_ENTRIES_VIEW_NAME v
            JOIN $GROUPS_TABLE_NAME g ON g.group_id = v.group_id
            WHERE v.status = '${Status.PROCESSED.name}'
              AND v.processing_result IN ('${ProcessingResult.NO_ISSUES.name}', '${ProcessingResult.HAS_WARNINGS.name}')
              AND v.released_at IS NULL
              AND v.finished_processing_at <= ?
            GROUP BY v.submitter, v.group_id, g.group_name, v.organism
            ORDER BY v.submitter, v.group_id, v.organism
            """.trimIndent(),
            args = listOf(
                KotlinLocalDateTimeColumnType() to processedBefore,
            ),
        ) { rs ->
            buildList {
                while (rs.next()) {
                    add(
                        AwaitingApprovalCount(
                            submitter = rs.getString(1),
                            groupId = rs.getInt(2),
                            groupName = rs.getString(3),
                            organism = rs.getString(4),
                            count = rs.getLong(5),
                        ),
                    )
                }
            }
        } ?: emptyList()
    }
}
