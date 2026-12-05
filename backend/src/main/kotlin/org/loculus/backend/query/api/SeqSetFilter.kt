package org.loculus.backend.query.api

import org.loculus.backend.controller.NotFoundException
import org.loculus.backend.query.filter.Filter
import org.loculus.backend.query.filter.Or
import org.loculus.backend.query.filter.StringEquals
import org.loculus.backend.query.index.InMemoryOrganismIndex
import org.loculus.backend.query.request.QueryBadRequestException
import org.loculus.backend.query.schema.QuerySchema
import org.loculus.backend.service.seqsetcitations.SeqSetCitationsDatabaseService
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty
import org.springframework.stereotype.Component

/** the records (accessions or accession versions, as stored) of a SeqSet given as `<id>` (latest) or `<id>.<version>` */
fun interface SeqSetResolver {
    fun records(seqSet: String): List<String>
}

@Component
@ConditionalOnProperty(prefix = "loculus.query-engine", name = ["enabled"], havingValue = "true")
class DatabaseSeqSetResolver(private val seqSets: SeqSetCitationsDatabaseService) : SeqSetResolver {
    override fun records(seqSet: String): List<String> {
        val version = seqSet.substringAfterLast('.', "").toLongOrNull()
        val id = if (version == null) seqSet else seqSet.substringBeforeLast('.')
        return try {
            seqSets.getSeqSetRecords(id, version).map { it.accession }
        } catch (e: NotFoundException) {
            throw LapisNotFoundException(e.message ?: "SeqSet $seqSet does not exist")
        }
    }
}

/**
 * `seqSet=<id>[.<version>]`: entries that are records of the SeqSet. A record with a version matches that accession
 * version, one without matches every version of the accession (combine with versionStatus to get the latest). Both
 * fields are looked up by value in the index, so a SeqSet of 1,000 records costs ~0.25 ms.
 */
object SeqSetFilter {
    const val PARAMETER = "seqSet"

    fun of(schema: QuerySchema, records: List<String>): Filter {
        val accessionField = InMemoryOrganismIndex.ACCESSION_FIELD
        if (schema.field(accessionField) == null) {
            throw QueryBadRequestException("$PARAMETER needs an '$accessionField' metadata field")
        }
        return Or(
            records.distinct().map { record ->
                if (record.substringAfterLast('.', "").toLongOrNull() != null) {
                    StringEquals(schema.primaryKey, record)
                } else {
                    StringEquals(accessionField, record)
                }
            },
        )
    }
}
