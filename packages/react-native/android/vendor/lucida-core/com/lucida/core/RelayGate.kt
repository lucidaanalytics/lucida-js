package com.lucida.core

private const val GATE_KEY = "lc_watch_gate"
private const val GATE_CAP = 50

/**
 * Decides which relayed watch events the phone may still forward: none timed while analytics consent was revoked
 * (the watch may not have heard of it yet), none under an id that reset() retired. [store] is the ungated one:
 * a revocation is a consent record, like `lc_consent`.
 */
internal class RelayGate(private val store: KeyValueStore, private val clock: Clock) {
    /** `[from]` or `[from, to]` in epoch ms. */
    private val off = ArrayList<List<Long>>()
    private var retired = emptyList<String>()

    init {
        store.get(GATE_KEY)?.let { runCatching { Json.decodeObj(it) }.getOrNull() }?.let { s ->
            (s["off"] as? List<*>)?.forEach { w -> (w as? List<*>)?.let { off.add(it.map { n -> (n as Number).toLong() }) } }
            retired = (s["retired"] as? List<*>)?.filterIsInstance<String>() ?: emptyList()
        }
    }

    /** Call only when the analytics decision actually changed. */
    @Synchronized fun consentChanged(granted: Boolean) {
        val now = clock.nowMs()
        if (!granted) {
            off.add(listOf(now))
            // Merging the two oldest only ever drops more.
            if (off.size > GATE_CAP) {
                val merged = listOf(off[0][0], off[1].last())
                off.removeAt(0)
                off[0] = merged
            }
        } else if (off.lastOrNull()?.size == 1) {
            off[off.lastIndex] = off.last() + now
        } else {
            return
        }
        save()
    }

    /** reset(): these ids belong to the user who left. Nothing is stored before a first consent. */
    @Synchronized fun retire(ids: List<String>, granted: Boolean) {
        retired = (retired - ids.toSet() + ids.distinct()).takeLast(GATE_CAP)
        if (granted || store.get(GATE_KEY) != null) save()
    }

    @Synchronized fun allows(eventId: String, timestamp: String, distinctId: String): Boolean {
        if (eventId != distinctId && eventId in retired) return false
        if (off.isEmpty()) return true
        val t = runCatching { java.time.Instant.parse(timestamp).toEpochMilli() }.getOrNull() ?: return false
        return off.none { t >= it[0] && (it.size == 1 || t < it[1]) }
    }

    private fun save() = store.set(GATE_KEY, Json.encode(mapOf("off" to off, "retired" to retired)))
}
