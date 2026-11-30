package com.lucida.android

import com.lucida.core.ReplayRecorder
import okhttp3.Interceptor
import okhttp3.Response
import java.io.IOException

/**
 * Opt-in OkHttp interceptor that times each request for session replay (needs `ReplayConfig(captureNetwork = true)`).
 * Records method, redacted URL, status and duration only; the request and response pass through unchanged.
 * `OkHttpClient.Builder().addInterceptor(LucidaOkHttpInterceptor())`.
 */
class LucidaOkHttpInterceptor(
    private val recorder: () -> ReplayRecorder? = { LucidaAndroid.clientOrNull?.replay },
    private val nowMs: () -> Long = System::currentTimeMillis,
) : Interceptor {
    override fun intercept(chain: Interceptor.Chain): Response {
        val request = chain.request()
        val start = nowMs()
        val response = try {
            chain.proceed(request)
        } catch (e: IOException) {
            record(request.method, request.url.toString(), 0, start)
            throw e
        }
        record(request.method, request.url.toString(), response.code, start)
        return response
    }

    private fun record(method: String, url: String, status: Int, start: Long) {
        recorder()?.network(method, url, status, start, nowMs() - start, "okhttp")
    }
}
