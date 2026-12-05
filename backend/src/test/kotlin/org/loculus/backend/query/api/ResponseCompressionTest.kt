package org.loculus.backend.query.api

import com.github.luben.zstd.ZstdInputStream
import org.hamcrest.MatcherAssert.assertThat
import org.hamcrest.Matchers.equalTo
import org.junit.jupiter.api.Test
import java.io.ByteArrayOutputStream
import kotlin.random.Random

class ResponseCompressionTest {
    @Test
    fun `download streams decode, fall back to the small window when all slots are taken, and free their slot`() {
        val plain = Random(3).nextBytes(200_000).let { it + it }
        val max = ResponseCompression.MAX_LARGE_WINDOW_STREAMS
        assertThat(ResponseCompression.largeWindowStreamsAvailable, equalTo(max))

        val outs = List(max + 1) { ByteArrayOutputStream() }
        val streams = outs.map { ResponseCompression.zstdDownloadOutputStream(it) }
        assertThat(ResponseCompression.largeWindowStreamsAvailable, equalTo(0))
        streams.forEach { it.use { s -> s.write(plain) } }
        assertThat(ResponseCompression.largeWindowStreamsAvailable, equalTo(max))
        outs.forEach {
            assertThat(ZstdInputStream(it.toByteArray().inputStream()).readBytes().contentEquals(plain), equalTo(true))
        }
    }
}
