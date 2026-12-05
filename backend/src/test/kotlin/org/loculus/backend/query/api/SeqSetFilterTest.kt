package org.loculus.backend.query.api

import io.mockk.every
import io.mockk.mockk
import org.hamcrest.MatcherAssert.assertThat
import org.hamcrest.Matchers.containsString
import org.hamcrest.Matchers.equalTo
import org.junit.jupiter.api.Test
import org.loculus.backend.query.QuerySchemaRegistry
import org.loculus.backend.query.filter.And
import org.loculus.backend.query.filter.StringEquals
import org.loculus.backend.query.index.InMemoryOrganismIndex
import org.loculus.backend.query.index.IndexRow
import org.loculus.backend.query.index.IndexTestSupport
import org.loculus.backend.query.index.OrganismIndex
import org.loculus.backend.query.index.OrganismIndexProvider
import org.loculus.backend.query.schema.FieldType
import org.loculus.backend.query.schema.MetadataField
import org.springframework.test.web.servlet.MockMvc
import org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get
import org.springframework.test.web.servlet.setup.MockMvcBuilders

class SeqSetFilterTest {
    private val schema = IndexTestSupport.schema(
        metadata = listOf(
            MetadataField("accessionVersion", FieldType.STRING),
            MetadataField("accession", FieldType.STRING),
            MetadataField("version", FieldType.INT),
            MetadataField("country", FieldType.STRING),
        ),
    )

    private val index = InMemoryOrganismIndex.build(
        schema,
        listOf("A" to 1, "A" to 2, "B" to 1, "C" to 1).mapIndexed { id, (accession, version) ->
            IndexRow.of(
                schema,
                id,
                mapOf(
                    "accessionVersion" to "$accession.$version",
                    "accession" to accession,
                    "version" to version.toLong(),
                    "country" to "CH",
                ),
            )
        },
    )

    @Test
    fun `versioned records match that version, unversioned ones every version`() {
        assertThat(
            index.evaluate(SeqSetFilter.of(schema, listOf("A.1", "B"))).toArray().toList(),
            equalTo(listOf(0, 2)),
        )
        assertThat(index.evaluate(SeqSetFilter.of(schema, listOf("A"))).toArray().toList(), equalTo(listOf(0, 1)))
        assertThat(index.evaluate(SeqSetFilter.of(schema, emptyList())).isEmpty, equalTo(true))
    }

    private fun mockMvc(fake: FakeIndex, resolver: SeqSetResolver?): MockMvc {
        val schemas = mockk<QuerySchemaRegistry>()
        every { schemas.get(any()) } returns null
        every { schemas.get("test") } returns schema
        val provider = object : OrganismIndexProvider {
            override fun get(organism: String): OrganismIndex = fake
        }
        val controller =
            LapisQueryController(schemas, provider, DefaultQueryRequestParser(), FakeStore(emptyMap()), null, resolver)
        return MockMvcBuilders.standaloneSetup(controller).setControllerAdvice(LapisExceptionHandler(schemas)).build()
    }

    @Test
    fun `the seqSet parameter restricts the parsed filter to the SeqSet's records`() {
        val fake = FakeIndex(schema, emptyMap())
        val resolver = SeqSetResolver { seqSet ->
            if (seqSet == "LOC_SS_1.2") listOf("A.1", "B") else throw LapisNotFoundException("no $seqSet")
        }
        val mvc = mockMvc(fake, resolver)

        val ok = mvc.perform(get("/test/sample/aggregated?country=CH&seqSet=LOC_SS_1.2")).andReturn().response
        assertThat(ok.status, equalTo(200))
        val filter = fake.lastFilter as And
        assertThat(filter.children[0], equalTo(StringEquals("country", "CH")))
        assertThat(filter.children[1], equalTo(SeqSetFilter.of(schema, listOf("A.1", "B"))))

        assertThat(
            mvc.perform(get("/test/sample/aggregated?seqSet=LOC_SS_9")).andReturn().response.status,
            equalTo(404),
        )
        val twice = mvc.perform(get("/test/sample/aggregated?seqSet=a&seqSet=b")).andReturn().response
        assertThat(twice.status, equalTo(400))
        assertThat(twice.contentAsString, containsString("exactly one SeqSet"))
        val disabled = mockMvc(fake, null).perform(get("/test/sample/aggregated?seqSet=LOC_SS_1")).andReturn().response
        assertThat(disabled.status, equalTo(400))
    }
}
