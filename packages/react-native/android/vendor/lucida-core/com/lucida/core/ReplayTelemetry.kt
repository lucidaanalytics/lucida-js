package com.lucida.core

import java.net.URI

/**
 * Replay-only network and console entries in the browser recorder's shapes (`replay/network.ts`, `console.ts`), shipped as
 * rrweb custom events (type 5). No headers, no bodies; query values, user info and fragments are stripped.
 */
object ReplayTelemetry {
    const val MAX_LOG_CHARS = 1000

    /** `{method, url, status, start, duration, type}`; status 0 = failed before a response. */
    fun network(method: String, url: String, status: Int, startMs: Long, durationMs: Long, type: String): Obj = mapOf(
        "method" to method.uppercase(), "url" to redact(url), "status" to status,
        "start" to startMs, "duration" to maxOf(0L, durationMs), "type" to type,
    )

    /** `{level, args}`; under masking the text is withheld and the level kept. */
    fun console(level: String, line: String, masked: Boolean): Obj =
        mapOf("level" to level, "args" to listOf(if (masked) "[masked]" else line.take(MAX_LOG_CHARS)))

    /** Scheme, host, port and path; query keys stay with empty values. Unparseable input is dropped to "". */
    fun redact(url: String): String {
        val u = runCatching { URI(url) }.getOrNull() ?: return ""
        if (u.scheme == null || u.host == null) return ""
        val base = runCatching { URI(u.scheme, null, u.host, u.port, u.path, null, null).toString() }.getOrNull() ?: return ""
        val keys = u.rawQuery?.split('&')?.filter { it.isNotEmpty() }?.joinToString("&") { p -> if ('=' in p) p.substringBefore('=') + "=" else p }
        return if (keys.isNullOrEmpty()) base else "$base?$keys"
    }

    /** rrweb custom event wrapping a [network] or [console] payload. */
    fun event(tag: String, payload: Obj, ts: Long): Obj = mapOf("type" to 5, "timestamp" to ts, "data" to mapOf("tag" to tag, "payload" to payload))

    /** The SDK's own requests (capture, replay, flags) are never recorded. */
    fun isOwn(url: String, apiHost: String): Boolean {
        val own = runCatching { URI(apiHost).host }.getOrNull() ?: return false
        return runCatching { URI(url).host }.getOrNull()?.equals(own, ignoreCase = true) == true
    }
}

/**
 * Events and screens seen before `GET /v1/config` arrived (trigger groups are empty until then). Each is replayed into
 * the groups once they load, if it belongs to the session that is current at that moment. Thread-safe; at most [cap].
 */
class EarlyTriggerInputs(private val cap: Int = 100) {
    private class Input(val session: String?, val screen: String?, val event: String?, val props: Obj)
    private val inputs = ArrayList<Input>()
    private var closed = false

    @Synchronized fun event(session: String?, name: String, props: Obj) {
        if (!closed && inputs.size < cap) inputs.add(Input(session, if (name == "\$screen") props["\$screen_name"] as? String else null, name, props))
    }

    @Synchronized fun screen(session: String?, name: String) {
        if (!closed && inputs.size < cap) inputs.add(Input(session, name, null, emptyMap()))
    }

    /** Feeds the current session's inputs into [triggers] and stops collecting. */
    @Synchronized fun drainInto(triggers: ReplayTriggers, session: String) {
        for (i in inputs) {
            if (i.session != null && i.session != session) continue
            i.screen?.let { triggers.screen(it) }
            i.event?.let { triggers.event(it, i.props) }
        }
        inputs.clear()
        closed = true
    }
}
