package org.loculus.backend.query.api

import com.aayushatharva.brotli4j.Brotli4jLoader
import com.aayushatharva.brotli4j.encoder.BrotliOutputStream
import com.aayushatharva.brotli4j.encoder.Encoder
import com.github.luben.zstd.ZstdOutputStream
import java.io.FilterOutputStream
import java.io.OutputStream
import java.util.concurrent.Semaphore
import java.util.zip.Deflater
import java.util.zip.GZIPOutputStream

/** the compressors of query responses (Content-Encoding, or the `compression` parameter of downloads) */
object ResponseCompression {
    const val ZSTD_LEVEL = 3

    /**
     * Level 6 (zlib's default, as LAPIS uses) for tables. On SARS-CoV-2 details TSV, per thread: 6.81 MB at
     * 166 MB/s (level 1: 9.45 MB at 529 MB/s; level 8: 6.57 MB at 75 MB/s); aggregated JSON 1.25 MB at 323 MB/s
     * (level 1: 1.67 MB; level 8: 1.14 MB at 202 MB/s).
     */
    const val GZIP_LEVEL = Deflater.DEFAULT_COMPRESSION

    /**
     * Level 8 for sequences: its 258-byte "nice" match length and 1024-entry chain find the previous sequence
     * within deflate's 32 kb window. On 3,000 SARS-CoV-2 sequences (84 MB of FASTA), per thread: 1.40 MB at
     * 51 MB/s, against 11.15 MB at 20 MB/s at level 6 and 27.2 MB at 163 MB/s at level 1; level 9 gains <1 %.
     * Genomes longer than the window (mpox) cannot match the previous sequence at any level.
     */
    const val GZIP_SEQUENCE_LEVEL = 8

    /**
     * Long-distance matching within an 8 MB window: sequences of one organism repeat far apart (SARS-CoV-2: ~1.6x
     * smaller at ~800 MB/s per thread). 8 MB is the most RFC 9659 allows for `Content-Encoding: zstd`, which browsers
     * enforce, and it bounds the native memory of each concurrent stream.
     */
    const val ZSTD_WINDOW_LOG = 23

    fun zstdOutputStream(out: OutputStream): OutputStream =
        ZstdOutputStream(out, ZSTD_LEVEL).apply { setLong(ZSTD_WINDOW_LOG) }

    /**
     * Explicit `compression=zstd` downloads are decoded by the zstd CLI or a library, not a browser, so they may
     * use a 128 MB window (the CLI's default decoding limit), without long-distance matching: on 633k SARS-CoV-2
     * sequences it made the file 15 % smaller (66 vs 77 MB) but compression 2.7x slower, and took 83 % of the
     * request thread, capping a download at ~270 MB/s of FASTA.
     * Each such stream holds ~140 MB of native memory, so at most [MAX_LARGE_WINDOW_STREAMS] run at once; further
     * downloads get the 8 MB window instead of waiting.
     */
    const val ZSTD_DOWNLOAD_WINDOW_LOG = 27
    const val MAX_LARGE_WINDOW_STREAMS = 8
    private val largeWindowPermits = Semaphore(MAX_LARGE_WINDOW_STREAMS)

    internal val largeWindowStreamsAvailable get() = largeWindowPermits.availablePermits()

    fun zstdDownloadOutputStream(out: OutputStream): OutputStream {
        if (!largeWindowPermits.tryAcquire()) return zstdOutputStream(out)
        val zstd = try {
            ZstdOutputStream(out, ZSTD_LEVEL).apply { setWindowLog(ZSTD_DOWNLOAD_WINDOW_LOG) }
        } catch (e: Throwable) {
            largeWindowPermits.release()
            throw e
        }
        return object : FilterOutputStream(zstd) {
            private var released = false

            override fun write(b: ByteArray, off: Int, len: Int) = zstd.write(b, off, len)

            override fun close() {
                try {
                    zstd.close()
                } finally {
                    if (!released) {
                        released = true
                        largeWindowPermits.release()
                    }
                }
            }
        }
    }

    /**
     * Quality 4 with a 16 MB window (the most RFC 7932 decoders must accept): on SARS-CoV-2 and mpox FASTA ~25x
     * smaller than gzip-1 and ~5x faster (~900 MB/s per thread), close to zstd with long matching. For clients
     * that accept br but not zstd.
     */
    const val BROTLI_QUALITY = 4
    const val BROTLI_WINDOW_LOG = 24
    private const val BROTLI_UNCOMPRESSED_BLOCK = 1 shl 16

    /** false if the native library cannot be loaded; br is then never negotiated */
    val brotliAvailable: Boolean by lazy { Brotli4jLoader.isAvailable() }

    private val brotliParameters by lazy {
        Brotli4jLoader.ensureAvailability()
        Encoder.Parameters().setQuality(BROTLI_QUALITY).setWindow(BROTLI_WINDOW_LOG)
    }

    fun brotliOutputStream(out: OutputStream): OutputStream = BrotliOutputStream(out, brotliParameters, BUFFER_SIZE)

    fun gzipOutputStream(out: OutputStream, bufferSize: Int, level: Int = GZIP_LEVEL): OutputStream =
        object : GZIPOutputStream(out, bufferSize) {
            init {
                def.setLevel(level)
            }
        }
    private const val BUFFER_SIZE = 64 * 1024
}
