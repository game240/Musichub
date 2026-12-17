package com.musichub.backend.global.security

import com.google.api.client.googleapis.auth.oauth2.GoogleIdToken
import com.google.api.client.googleapis.auth.oauth2.GoogleIdTokenVerifier
import com.google.api.client.googleapis.auth.oauth2.GooglePublicKeysManager
import com.google.api.client.http.HttpTransport
import com.google.api.client.http.LowLevelHttpRequest
import com.google.api.client.http.LowLevelHttpResponse
import com.google.api.client.json.gson.GsonFactory
import org.slf4j.LoggerFactory
import org.springframework.beans.factory.annotation.Value
import org.springframework.boot.context.event.ApplicationReadyEvent
import org.springframework.context.event.EventListener
import org.springframework.scheduling.annotation.Scheduled
import org.springframework.stereotype.Service
import java.io.IOException
import java.io.InputStream
import java.net.URI
import java.net.http.HttpClient
import java.net.http.HttpRequest
import java.net.http.HttpResponse
import java.time.Duration
import java.util.Collections

@Service
class GoogleTokenVerifierService(
    @Value("\${musichub.auth.google.client-id}") private val googleClientId: String
) {
    private val log = LoggerFactory.getLogger(GoogleTokenVerifierService::class.java)

    companion object {
        private const val HTTP_TIMEOUT_MS = 3_000L
        private const val PROACTIVE_REFRESH_SKEW_MS = 15 * 60 * 1000L // 15 minutes before expiry
        private val RESTRICTED_HTTP_HEADERS = setOf("content-length", "host", "connection", "expect", "upgrade")
    }

    private val httpClient: HttpClient by lazy {
        HttpClient.newBuilder()
            .connectTimeout(Duration.ofMillis(HTTP_TIMEOUT_MS))
            .followRedirects(HttpClient.Redirect.NORMAL)
            .build()
    }

    private val httpTransport: HttpTransport by lazy {
        object : HttpTransport() {
            override fun buildRequest(method: String, url: String): LowLevelHttpRequest {
                return JavaNetLowLevelHttpRequest(httpClient, method, url, HTTP_TIMEOUT_MS)
            }
        }
    }

    private val publicKeysManager: GooglePublicKeysManager by lazy {
        GooglePublicKeysManager.Builder(httpTransport, GsonFactory.getDefaultInstance())
            .build()
    }

    private val verifier: GoogleIdTokenVerifier by lazy {
        GoogleIdTokenVerifier.Builder(publicKeysManager)
            .setAudience(Collections.singletonList(googleClientId))
            .build()
    }

    private fun isConfigured(): Boolean {
        return googleClientId.isNotBlank() && !googleClientId.startsWith("your-")
    }

    @EventListener(ApplicationReadyEvent::class)
    fun warmUpGoogleVerifier() {
        if (!isConfigured()) {
            return
        }
        Thread({
            refreshPublicKeysSafely("startup warmup")
        }, "google-oidc-warmup").apply {
            isDaemon = true
            start()
        }
    }

    @Scheduled(fixedDelay = 600_000L, initialDelay = 600_000L)
    fun refreshPublicKeysBeforeExpiry() {
        if (!isConfigured()) {
            return
        }
        val expiresAt = publicKeysManager.expirationTimeMilliseconds
        if (expiresAt == 0L || System.currentTimeMillis() + PROACTIVE_REFRESH_SKEW_MS >= expiresAt) {
            refreshPublicKeysSafely("scheduled refresh")
        }
    }

    private fun refreshPublicKeysSafely(reason: String) {
        runCatching {
            publicKeysManager.refresh()
            log.debug("Google OIDC public keys refreshed ({})", reason)
        }.onFailure { e ->
            log.debug("Google OIDC public key {} skipped or failed: {}", reason, e.message)
        }
    }

    fun verify(idTokenString: String): GoogleIdToken {
        return verifier.verify(idTokenString)
            ?: throw IllegalArgumentException("유효하지 않은 Google ID Token입니다.")
    }

    private class JavaNetLowLevelHttpRequest(
        private val client: HttpClient,
        private val method: String,
        private val url: String,
        private val defaultTimeoutMs: Long
    ) : LowLevelHttpRequest() {

        private val headers = mutableListOf<Pair<String, String>>()
        private var readTimeoutMs: Long = defaultTimeoutMs

        override fun addHeader(name: String, value: String) {
            headers.add(name to value)
        }

        override fun setTimeout(connectTimeout: Int, readTimeout: Int) {
            if (readTimeout > 0) {
                readTimeoutMs = minOf(readTimeout.toLong(), defaultTimeoutMs)
            }
        }

        override fun execute(): LowLevelHttpResponse {
            val builder = HttpRequest.newBuilder(URI.create(url))
                .timeout(Duration.ofMillis(readTimeoutMs))

            if (method.equals("GET", ignoreCase = true)) {
                builder.GET()
            } else {
                builder.method(method, HttpRequest.BodyPublishers.noBody())
            }

            for ((name, value) in headers) {
                if (name.lowercase() !in RESTRICTED_HTTP_HEADERS) {
                    builder.header(name, value)
                }
            }

            val response = try {
                client.send(builder.build(), HttpResponse.BodyHandlers.ofInputStream())
            } catch (e: InterruptedException) {
                Thread.currentThread().interrupt()
                throw IOException("Interrupted while fetching Google OIDC public keys", e)
            }
            return JavaNetLowLevelHttpResponse(response)
        }
    }

    private class JavaNetLowLevelHttpResponse(
        private val response: HttpResponse<InputStream>
    ) : LowLevelHttpResponse() {

        private val flatHeaders: List<Pair<String, String>> = response.headers().map().entries
            .flatMap { (name, values) -> values.map { name to it } }

        override fun getContent(): InputStream = response.body()

        override fun getContentEncoding(): String? =
            response.headers().firstValue("Content-Encoding").orElse(null)

        override fun getContentLength(): Long =
            response.headers().firstValueAsLong("Content-Length").orElse(-1L)

        override fun getContentType(): String? =
            response.headers().firstValue("Content-Type").orElse(null)

        override fun getStatusLine(): String = "HTTP ${response.statusCode()}"

        override fun getStatusCode(): Int = response.statusCode()

        override fun getReasonPhrase(): String? = null

        override fun getHeaderCount(): Int = flatHeaders.size

        override fun getHeaderName(index: Int): String = flatHeaders[index].first

        override fun getHeaderValue(index: Int): String = flatHeaders[index].second

        override fun disconnect() {
            runCatching { response.body().close() }
        }
    }
}
