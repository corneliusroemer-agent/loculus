package org.loculus.backend.query.api

import org.junit.jupiter.api.Test
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable
import org.loculus.backend.query.filter.And
import org.loculus.backend.query.filter.Filter
import org.loculus.backend.query.filter.StringEquals
import org.loculus.backend.query.index.InMemoryOrganismIndex
import org.loculus.backend.query.index.SyntheticData
import org.loculus.backend.query.request.Endpoint
import org.loculus.backend.query.request.QueryRequest
import java.io.File
import kotlin.random.Random

/**
 * What a `seqSet=` request costs per SeqSet size, split into its steps: turning the records into the `Or` filter,
 * evaluating it, and hashing the request for its ETag (the hash covers the request's toString). The records are
 * random entries of a synthetic index, half as accession versions and half as bare accessions.
 *
 *   QUERY_SEQSET_BENCHMARK=1 TEST_MAX_HEAP=16g [SEQSET_SIZES=1000,100000,1000000] [SEQSET_ENTRIES=1200000] \
 *   [SEQSET_BENCHMARK_OUT=results.tsv] ./gradlew test --tests '*SeqSetFilterBenchmark'
 *
 * Reading the records from Postgres is not included.
 */
@EnabledIfEnvironmentVariable(named = "QUERY_SEQSET_BENCHMARK", matches = "1")
class SeqSetFilterBenchmark {
    private val sizes = (System.getenv("SEQSET_SIZES") ?: "1000,100000,1000000").split(',').map { it.trim().toInt() }
    private val entries = System.getenv("SEQSET_ENTRIES")?.toInt() ?: (sizes.max() * 6 / 5)

    private fun <T> median(runs: Int = 5, op: () -> T): Pair<Double, T> {
        op()
        var result: T? = null
        val times = DoubleArray(runs) {
            val start = System.nanoTime()
            result = op()
            (System.nanoTime() - start) / 1e6
        }
        times.sort()
        @Suppress("UNCHECKED_CAST")
        return times[runs / 2] to (result as T)
    }

    private fun usedHeap(): Long {
        repeat(3) { System.gc() }
        val rt = Runtime.getRuntime()
        return rt.totalMemory() - rt.freeMemory()
    }

    @Test
    fun benchmark() {
        val data = SyntheticData()
        val rows = (0 until entries).map { data.row(it) }
        val index = InMemoryOrganismIndex.build(data.schema, rows)
        val latest = StringEquals("versionStatus", "LATEST_VERSION")
        val random = Random(3)
        val out = StringBuilder("records\tstep\tmedian_ms\n")
        for (size in sizes) {
            val records = (0 until entries).shuffled(random).take(size).map { id ->
                val accessionVersion = data.metadataOf(rows[id])["accessionVersion"] as String
                if (id % 2 == 0) accessionVersion else accessionVersion.substringBeforeLast('.')
            }
            val before = usedHeap()
            val (buildMs, filter) = median { SeqSetFilter.of(data.schema, records) }
            val heapMb = (usedHeap() - before) / 1e6
            val request = QueryRequest(Endpoint.AGGREGATED, filter = And(listOf<Filter>(filter, latest)))
            val (evalMs, ids) = median { index.evaluate(request.filter) }
            val (hashMs, _) = median { LapisQueryController.requestHash("synthetic", null, request, null) }
            val (aggregateMs, _) = median { index.aggregate(ids, listOf("country")) }
            val steps = listOf(
                "build Or filter" to buildMs,
                "evaluate with latest" to evalMs,
                "request hash (ETag)" to hashMs,
                "aggregate by country" to aggregateMs,
            )
            steps.forEach { (step, ms) ->
                out.append("$size\t$step\t%.3f\n".format(ms))
                println("bench seqset %8d %-28s %10.3f ms".format(size, step, ms))
            }
            out.append("$size\tOr filter heap (MB, approx.)\t%.1f\n".format(heapMb))
            out.append("$size\tmatching latest entries\t${ids.cardinality}\n")
            println("bench seqset %8d Or filter heap ~%.1f MB, %d matches".format(size, heapMb, ids.cardinality))
        }
        System.getenv("SEQSET_BENCHMARK_OUT")?.let { File(it).writeText(out.toString()) }
    }
}
