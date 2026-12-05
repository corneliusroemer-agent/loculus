package org.loculus.backend.config

import org.hamcrest.MatcherAssert.assertThat
import org.hamcrest.Matchers.empty
import org.junit.jupiter.api.Test
import org.loculus.backend.testutil.EndpointTest
import org.springframework.beans.factory.annotation.Autowired
import org.springframework.context.ApplicationContext
import org.springframework.test.web.servlet.MockMvc
import org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get
import org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath
import org.springframework.test.web.servlet.result.MockMvcResultMatchers.status
import javax.sql.DataSource

@EndpointTest(
    properties = [
        "$LIVENESS_REQUIRES_SCHEMA_PROPERTY=true",
        "management.endpoint.health.group.liveness.include=livenessState,databaseSchema",
    ],
)
class DatabaseSchemaHealthIndicatorTest(@Autowired val mockMvc: MockMvc, @Autowired val dataSource: DataSource) {

    @Test
    fun `GIVEN the schema is present THEN liveness is UP`() {
        mockMvc.perform(get("/liveness"))
            .andExpect(status().isOk)
            .andExpect(jsonPath("$.status").value("UP"))
    }

    @Test
    fun `GIVEN the database lost its schema after startup THEN liveness is DOWN`() {
        execute("alter table flyway_schema_history rename to flyway_schema_history_hidden")
        try {
            mockMvc.perform(get("/liveness"))
                .andExpect(status().isServiceUnavailable)
                .andExpect(jsonPath("$.status").value("DOWN"))
        } finally {
            execute("alter table flyway_schema_history_hidden rename to flyway_schema_history")
        }

        mockMvc.perform(get("/liveness"))
            .andExpect(status().isOk)
    }

    private fun execute(sql: String) {
        dataSource.connection.use { connection -> connection.createStatement().use { it.execute(sql) } }
    }
}

@EndpointTest
class DatabaseSchemaHealthIndicatorDisabledByDefaultTest(
    @Autowired val mockMvc: MockMvc,
    @Autowired val applicationContext: ApplicationContext,
    @Autowired val dataSource: DataSource,
) {

    @Test
    fun `GIVEN the flag is not set THEN liveness ignores the schema`() {
        assertThat(applicationContext.getBeanNamesForType(DatabaseSchemaHealthIndicator::class.java).toList(), empty())

        dataSource.connection.use { connection ->
            connection.createStatement().use {
                it.execute("alter table flyway_schema_history rename to flyway_schema_history_hidden")
            }
        }
        try {
            mockMvc.perform(get("/liveness"))
                .andExpect(status().isOk)
                .andExpect(jsonPath("$.status").value("UP"))
        } finally {
            dataSource.connection.use { connection ->
                connection.createStatement().use {
                    it.execute("alter table flyway_schema_history_hidden rename to flyway_schema_history")
                }
            }
        }
    }
}
