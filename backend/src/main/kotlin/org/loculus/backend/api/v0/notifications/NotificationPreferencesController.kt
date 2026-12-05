package org.loculus.backend.api.v0.notifications

import io.swagger.v3.oas.annotations.Operation
import io.swagger.v3.oas.annotations.security.SecurityRequirement
import org.loculus.backend.auth.AuthenticatedUser
import org.loculus.backend.auth.HiddenParam
import org.loculus.backend.errors.UnprocessableEntityException
import org.loculus.backend.service.notification.NotificationDatabaseService
import org.loculus.backend.service.notification.NotificationKind
import org.springframework.http.MediaType
import org.springframework.web.bind.annotation.GetMapping
import org.springframework.web.bind.annotation.PutMapping
import org.springframework.web.bind.annotation.RequestBody
import org.springframework.web.bind.annotation.RestController

@RestController
@SecurityRequirement(name = "bearerAuth")
class NotificationPreferencesController(private val notificationDatabaseService: NotificationDatabaseService) {

    @Operation(description = "Get the email notification preferences of the authenticated user")
    @GetMapping("/notification-preferences", produces = [MediaType.APPLICATION_JSON_VALUE])
    fun getNotificationPreferences(@HiddenParam authenticatedUser: AuthenticatedUser): Map<String, Boolean> =
        notificationDatabaseService.getPreferences(authenticatedUser.username)

    @Operation(
        description = "Set email notification preferences of the authenticated user. " +
            "The body maps notification kinds to whether they are enabled; omitted kinds are left unchanged.",
    )
    @PutMapping("/notification-preferences", produces = [MediaType.APPLICATION_JSON_VALUE])
    fun setNotificationPreferences(
        @HiddenParam authenticatedUser: AuthenticatedUser,
        @RequestBody preferences: Map<String, Boolean>,
    ): Map<String, Boolean> {
        val parsed = preferences.mapKeys { (key, _) ->
            NotificationKind.entries.find { it.key == key }
                ?: throw UnprocessableEntityException(
                    "Unknown notification kind '$key'. Known kinds: ${NotificationKind.entries.map { it.key }}",
                )
        }
        notificationDatabaseService.setPreferences(authenticatedUser.username, parsed)
        return notificationDatabaseService.getPreferences(authenticatedUser.username)
    }
}
