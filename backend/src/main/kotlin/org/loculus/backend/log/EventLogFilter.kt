package org.loculus.backend.log

import jakarta.servlet.AsyncEvent
import jakarta.servlet.AsyncListener
import jakarta.servlet.FilterChain
import jakarta.servlet.ServletOutputStream
import jakarta.servlet.WriteListener
import jakarta.servlet.http.HttpServletRequest
import jakarta.servlet.http.HttpServletResponse
import jakarta.servlet.http.HttpServletResponseWrapper
import org.loculus.backend.api.LoculusCustomHeaders.REQUEST_ID
import org.loculus.backend.auth.Roles
import org.springframework.beans.factory.annotation.Value
import org.springframework.core.annotation.Order
import org.springframework.http.HttpHeaders
import org.springframework.http.HttpStatus
import org.springframework.security.core.context.SecurityContextHolder
import org.springframework.security.oauth2.server.resource.authentication.JwtAuthenticationToken
import org.springframework.stereotype.Component
import org.springframework.web.context.request.NativeWebRequest
import org.springframework.web.context.request.RequestAttributes
import org.springframework.web.context.request.RequestContextHolder
import org.springframework.web.context.request.async.CallableProcessingInterceptor
import org.springframework.web.context.request.async.WebAsyncUtils
import org.springframework.web.filter.OncePerRequestFilter
import org.springframework.web.servlet.HandlerInterceptor
import org.springframework.web.servlet.HandlerMapping
import java.net.URLDecoder
import java.time.Instant
import java.util.concurrent.Callable
import java.util.concurrent.atomic.AtomicBoolean

const val HTTP_REQUEST_EVENT = "http_request"
const val EVENT_LOG_EXCLUDED_ROUTES_PROPERTY = "loculus.event-log.excluded-routes"

private const val ATTRIBUTE_PREFIX = "org.loculus.backend.log.event."
private const val USERNAME_ATTRIBUTE = ATTRIBUTE_PREFIX + "username"
private const val ACTOR_ROLE_ATTRIBUTE = ATTRIBUTE_PREFIX + "actorRole"
private const val GROUP_ID_ATTRIBUTE = ATTRIBUTE_PREFIX + "groupId"
private const val PIPELINE_VERSION_ATTRIBUTE = ATTRIBUTE_PREFIX + "pipelineVersion"
private const val ENTRY_COUNT_ATTRIBUTE = ATTRIBUTE_PREFIX + "entryCount"
private const val ACCESSIONS_ATTRIBUTE = ATTRIBUTE_PREFIX + "accessions"
private const val FAILED_PHASE_ATTRIBUTE = ATTRIBUTE_PREFIX + "failedPhase"
private const val ERROR_ATTRIBUTE = ATTRIBUTE_PREFIX + "error"
private const val DETAILS_ATTRIBUTE = ATTRIBUTE_PREFIX + "details"

private const val MAX_QUERY_PARAMS = 20
private const val CALLABLE_INTERCEPTOR_KEY = "eventLogCallableInterceptor"
private const val MAX_QUERY_PARAM_VALUE_LENGTH = 200

// Pipelines poll these in a loop (preprocessing every second when idle, SILO import every 30 s).
// A row is only written when a poll returns data or fails.
private val POLLING_ROUTE_SUFFIXES = setOf("/extract-unprocessed-data", "/get-released-data")

/**
 * Lets request handling code add details to the request's event. Calls outside a request do nothing.
 */
object EventContext {
    fun setEntryCount(count: Int) = set(ENTRY_COUNT_ATTRIBUTE, count)

    fun setAccessions(accessions: List<String>) {
        set(ENTRY_COUNT_ATTRIBUTE, accessions.size)
        set(ACCESSIONS_ATTRIBUTE, accessions.take(MAX_ACCESSIONS_SAMPLE))
    }

    fun markFailedPhase(phase: String) {
        val attributes = RequestContextHolder.getRequestAttributes() ?: return
        if (attributes.getAttribute(FAILED_PHASE_ATTRIBUTE, RequestAttributes.SCOPE_REQUEST) == null) {
            attributes.setAttribute(FAILED_PHASE_ATTRIBUTE, phase, RequestAttributes.SCOPE_REQUEST)
        }
    }

    fun setError(exception: Throwable) = set(ERROR_ATTRIBUTE, exception)

    fun addDetail(key: String, value: Any?) {
        val attributes = RequestContextHolder.getRequestAttributes() ?: return

        @Suppress("UNCHECKED_CAST")
        val details = attributes.getAttribute(DETAILS_ATTRIBUTE, RequestAttributes.SCOPE_REQUEST)
            as? MutableMap<String, Any?>
            ?: mutableMapOf<String, Any?>().also {
                attributes.setAttribute(DETAILS_ATTRIBUTE, it, RequestAttributes.SCOPE_REQUEST)
            }
        details[key] = value
    }

    private fun set(name: String, value: Any) {
        RequestContextHolder.getRequestAttributes()?.setAttribute(name, value, RequestAttributes.SCOPE_REQUEST)
    }
}

/**
 * Captures who sent a request while the security context is still set. The filter below runs outside of it.
 */
class EventContextInterceptor : HandlerInterceptor {
    override fun preHandle(request: HttpServletRequest, response: HttpServletResponse, handler: Any): Boolean {
        val authentication = SecurityContextHolder.getContext().authentication
        if (authentication is JwtAuthenticationToken) {
            request.setAttribute(USERNAME_ATTRIBUTE, authentication.token.getClaimAsString("preferred_username"))
            val authorities = authentication.authorities.map { it.authority }.toSet()
            request.setAttribute(
                ACTOR_ROLE_ATTRIBUTE,
                when {
                    Roles.PREPROCESSING_PIPELINE in authorities -> ActorRole.PREPROCESSING_PIPELINE
                    Roles.EXTERNAL_METADATA_UPDATER in authorities -> ActorRole.EXTERNAL_METADATA_UPDATER
                    Roles.SUPER_USER in authorities -> ActorRole.SUPER_USER
                    else -> ActorRole.USER
                },
            )
        }
        request.getParameter("groupId")?.toIntOrNull()?.let { request.setAttribute(GROUP_ID_ATTRIBUTE, it) }
        request.getParameter("pipelineVersion")?.toLongOrNull()?.let {
            request.setAttribute(PIPELINE_VERSION_ATTRIBUTE, it)
        }
        return true
    }
}

/**
 * Records one [HTTP_REQUEST_EVENT] per request, including requests that Spring Security rejects:
 * it runs before the security filters.
 */
@Component
@Order(-110)
class EventLogFilter(
    private val eventLog: EventLog,
    @Value("\${$EVENT_LOG_EXCLUDED_ROUTES_PROPERTY:}") excludedRoutes: String,
) : OncePerRequestFilter() {
    private val excludedRoutes = excludedRoutes.split(',').map { it.trim() }.filter { it.isNotEmpty() }.toSet()

    override fun doFilterInternal(request: HttpServletRequest, response: HttpServletResponse, chain: FilterChain) {
        if (request.method == "OPTIONS" || request.method == "HEAD") {
            chain.doFilter(request, response)
            return
        }

        val startedAt = Instant.now()
        val startNanos = System.nanoTime()
        val countingResponse = CountingResponse(response)
        val recorded = AtomicBoolean()
        fun recordOnce(unhandledException: Throwable?) {
            if (recorded.compareAndSet(false, true)) {
                recordEvent(request, countingResponse, startedAt, System.nanoTime() - startNanos, unhandledException)
            }
        }

        // A streamed body is written by a Callable after the filter chain returned, so the event waits for it.
        WebAsyncUtils.getAsyncManager(request).registerCallableInterceptor(
            CALLABLE_INTERCEPTOR_KEY,
            object : CallableProcessingInterceptor {
                override fun <T : Any> postProcess(
                    request: NativeWebRequest,
                    task: Callable<T>,
                    concurrentResult: Any?,
                ) = recordOnce(concurrentResult as? Throwable)
            },
        )

        try {
            chain.doFilter(request, countingResponse)
        } catch (e: Throwable) {
            recordOnce(e)
            throw e
        }

        if (request.isAsyncStarted) {
            request.asyncContext.addListener(
                object : AsyncListener {
                    override fun onComplete(event: AsyncEvent) = recordOnce(null)
                    override fun onTimeout(event: AsyncEvent) = recordOnce(event.throwable)
                    override fun onError(event: AsyncEvent) = recordOnce(event.throwable)
                    override fun onStartAsync(event: AsyncEvent) = Unit
                },
            )
        } else {
            recordOnce(null)
        }
    }

    private fun recordEvent(
        request: HttpServletRequest,
        response: CountingResponse,
        startedAt: Instant,
        durationNanos: Long,
        unhandledException: Throwable?,
    ) {
        try {
            val route = request.getAttribute(HandlerMapping.BEST_MATCHING_PATTERN_ATTRIBUTE) as? String
            if (route != null && route in excludedRoutes) {
                return
            }
            val status = if (unhandledException != null && response.status < 400) 500 else response.status
            val isNdjson = response.contentType?.contains("ndjson") == true
            val entryCount = request.getAttribute(ENTRY_COUNT_ATTRIBUTE) as? Int
                ?: if (isNdjson) response.newlines.toInt() else null
            if (route != null && POLLING_ROUTE_SUFFIXES.any { route.endsWith(it) } && status < 400 &&
                (status == HttpStatus.NOT_MODIFIED.value() || entryCount == 0)
            ) {
                return
            }

            val error = unhandledException ?: request.getAttribute(ERROR_ATTRIBUTE) as? Throwable
            val pathVariables = request.getAttribute(HandlerMapping.URI_TEMPLATE_VARIABLES_ATTRIBUTE) as? Map<*, *>
            val actorRole = request.getAttribute(ACTOR_ROLE_ATTRIBUTE) as? String ?: ActorRole.ANONYMOUS
            val client = clientOf(request.getHeader(HttpHeaders.USER_AGENT), actorRole)

            @Suppress("UNCHECKED_CAST")
            eventLog.record(
                Event(
                    type = HTTP_REQUEST_EVENT,
                    occurredAt = startedAt,
                    outcome = Outcome.ofHttpStatus(status),
                    requestId = response.getHeader(REQUEST_ID) ?: request.getHeader(REQUEST_ID),
                    method = request.method,
                    route = route,
                    httpStatus = status,
                    durationMs = durationNanos / 1_000_000,
                    bytesIn = request.contentLengthLong.takeIf { it >= 0 },
                    bytesOut = response.bytes,
                    clientIp = request.remoteAddr,
                    clientType = client.type,
                    clientProduct = client.product,
                    clientVersion = client.version,
                    channel = client.channel,
                    authMethod = authMethodOf(request),
                    actorRole = actorRole,
                    username = request.getAttribute(USERNAME_ATTRIBUTE) as? String,
                    organism = pathVariables?.get("organism") as? String,
                    groupId = request.getAttribute(GROUP_ID_ATTRIBUTE) as? Int
                        ?: (pathVariables?.get("groupId") as? String)?.toIntOrNull(),
                    entryCount = entryCount,
                    accessionsSample = request.getAttribute(ACCESSIONS_ATTRIBUTE) as? List<String>,
                    pipelineVersion = request.getAttribute(PIPELINE_VERSION_ATTRIBUTE) as? Long,
                    phase = request.getAttribute(FAILED_PHASE_ATTRIBUTE) as? String,
                    errorCode = error?.javaClass?.simpleName,
                    errorClass = error?.let { errorClassOf(it.message) },
                    errorMessage = error?.message,
                    queryParams = queryParamsOf(request.queryString),
                    details = buildMap {
                        (request.getAttribute(DETAILS_ATTRIBUTE) as? Map<String, Any?>)?.let { putAll(it) }
                        if (route == null) {
                            put("path_prefix", request.requestURI.split('/').take(3).joinToString("/"))
                        }
                    },
                ),
            )
        } catch (e: Exception) {
            logger.warn("Failed to record event for ${request.method} ${request.requestURI}", e)
        }
    }

    private fun authMethodOf(request: HttpServletRequest): String {
        val authorization = request.getHeader(HttpHeaders.AUTHORIZATION) ?: return "none"
        return if (authorization.startsWith("Bearer ", ignoreCase = true)) "bearer" else "other"
    }
}

fun queryParamsOf(queryString: String?): Map<String, String>? {
    if (queryString.isNullOrBlank()) {
        return null
    }
    return queryString.split('&')
        .filter { it.isNotBlank() }
        .map {
            URLDecoder.decode(it.substringBefore('='), Charsets.UTF_8) to
                URLDecoder.decode(it.substringAfter('=', ""), Charsets.UTF_8)
        }
        .groupBy({ it.first }, { it.second })
        .entries
        .sortedBy { it.key }
        .take(MAX_QUERY_PARAMS)
        .associate { (name, values) -> name to values.joinToString(",").take(MAX_QUERY_PARAM_VALUE_LENGTH) }
}

/** Counts the bytes and newlines written to the response body before the server compresses it. */
private class CountingResponse(response: HttpServletResponse) : HttpServletResponseWrapper(response) {
    @Volatile
    var bytes = 0L
        private set

    @Volatile
    var newlines = 0L
        private set

    private var outputStream: ServletOutputStream? = null

    // Writer output is not counted. Spring writes response bodies through the output stream.
    override fun getOutputStream(): ServletOutputStream = outputStream ?: CountingOutputStream(super.getOutputStream())
        .also { outputStream = it }

    private inner class CountingOutputStream(private val delegate: ServletOutputStream) : ServletOutputStream() {
        override fun write(b: Int) {
            delegate.write(b)
            bytes++
            if (b == '\n'.code) newlines++
        }

        override fun write(b: ByteArray, off: Int, len: Int) {
            delegate.write(b, off, len)
            bytes += len
            for (i in off until off + len) {
                if (b[i] == '\n'.code.toByte()) newlines++
            }
        }

        override fun flush() = delegate.flush()
        override fun close() = delegate.close()
        override fun isReady() = delegate.isReady
        override fun setWriteListener(listener: WriteListener) = delegate.setWriteListener(listener)
    }
}
