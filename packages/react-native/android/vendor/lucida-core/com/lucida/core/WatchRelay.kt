package com.lucida.core

/**
 * The watch <-> phone contract. Watch to phone: one wire event v1 as JSON. Phone to watch: `analytics` and, only while
 * granted, `distinct_id` ([Core.watchContext]).
 */

/** Port: how relayed events leave the watch. Adapter: lucida-wear's Data Layer sink; tests use [InMemoryWatchSink]. */
interface WatchSink {
    fun send(uuid: String, json: String)

    /** Consent revoked: discard whatever has not been delivered. */
    fun clear()
}

/** Test mode: keeps events in memory, nothing leaves the process. */
class InMemoryWatchSink : WatchSink {
    private val sent = ArrayList<String>()

    val json: List<String> @Synchronized get() = sent.toList()
    val events: List<Obj> get() = json.map(Json::decodeObj)
    @Synchronized override fun send(uuid: String, json: String) {
        sent.add(json)
    }

    @Synchronized override fun clear() = sent.clear()
}

private const val DECISION_KEY = "lc_watch_consent"

/**
 * Watch client that relays to the paired phone. It never asks for consent: every capture is dropped until the phone has
 * sent a granted decision, and events carry the phone's distinct_id. The last decision survives relaunches.
 */
class WatchClient(
    private val sink: WatchSink,
    private val store: KeyValueStore,
    private val clock: Clock = SystemClock,
    private val appVersion: String? = null,
) {
    private val session = SessionManager(store, clock)

    /** The phone's distinct_id while consent is granted, else null. */
    @Volatile var distinctId: String? = store.get(DECISION_KEY)?.let { runCatching { Json.decodeObj(it) }.getOrNull() }
        ?.takeIf { it["analytics"] == true }?.get("distinct_id") as? String
        private set

    val isEnabled get() = distinctId != null

    /** Apply the phone's decision. */
    @Synchronized fun consent(analytics: Boolean, id: String?) {
        distinctId = id?.takeIf { analytics && it.isNotEmpty() }
        store.set(DECISION_KEY, Json.encode(mapOf("analytics" to analytics, "distinct_id" to distinctId)))
        if (!analytics) {
            sink.clear()
            session.reset()
        }
    }

    @Synchronized fun capture(event: String, properties: Obj = emptyMap()) {
        val id = distinctId ?: return
        val now = clock.nowMs()
        val uuid = uuidv7(now)
        val p = LinkedHashMap<String, Any?>()
        appVersion?.let { p["\$app_version"] = it }
        p.putAll(properties)
        p["\$session_id"] = session.touch()
        p["\$lib"] = "lucida-wearos"
        p["\$lib_version"] = "0.1.0"
        p["\$device_type"] = "Wearable"
        sink.send(uuid, Json.encode(mapOf("uuid" to uuid, "event" to event, "distinct_id" to id, "timestamp" to java.time.Instant.ofEpochMilli(now).toString(), "properties" to p)))
    }

    fun screen(name: String, properties: Obj = emptyMap()) = capture("\$screen", properties + ("\$screen_name" to name))
}
