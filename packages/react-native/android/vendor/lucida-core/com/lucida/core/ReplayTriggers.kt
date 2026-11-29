package com.lucida.core

/**
 * One recording rule of the project's `replay_trigger_groups` (`GET /v1/config`), the browser SDK's model
 * (sdks/browser/src/replay/groups.ts). On mobile `url_patterns` are regular expressions searched in the screen name.
 */
data class ReplayTriggerGroup(
    val id: String,
    val matchAll: Boolean = false,
    val screenPatterns: List<String> = emptyList(),
    val events: List<String> = emptyList(),
    val eventFilters: List<EventFilter> = emptyList(),
    val flagKey: String? = null,
    val flagVariant: String? = null,
    val sampleRate: Double = 1.0,
    val minDurationMs: Long = 0,
) {
    data class PropCondition(val key: String, val op: String, val value: Any?)
    data class EventFilter(val event: String, val properties: List<PropCondition>)

    val hasEvents get() = events.isNotEmpty() || eventFilters.isNotEmpty()

    fun eventHit(name: String, props: Obj): Boolean =
        name in events || eventFilters.any { f ->
            f.event == name && f.properties.all { matchOp(it.op, props[it.key], props.containsKey(it.key), it.value, false) }
        }

    fun flagHit(v: Any?): Boolean = if (flagVariant != null) v == flagVariant else v != null && v != false && v != "false"

    companion object {
        fun parse(o: Map<*, *>): ReplayTriggerGroup? {
            val id = (o["id"] as? String)?.takeIf { it.isNotEmpty() } ?: return null
            fun strings(v: Any?) = (v as? List<*>)?.filterIsInstance<String>() ?: emptyList()
            val filters = (o["event_filters"] as? List<*>)?.filterIsInstance<Map<*, *>>()?.mapNotNull { f ->
                val e = f["event"] as? String ?: return@mapNotNull null
                val props = (f["properties"] as? List<*>)?.filterIsInstance<Map<*, *>>()?.mapNotNull { p ->
                    val k = p["key"] as? String
                    val op = p["op"] as? String
                    if (k == null || op == null) null else PropCondition(k, op, p["value"])
                } ?: emptyList()
                EventFilter(e, props)
            } ?: emptyList()
            val flag = o["flag"] as? Map<*, *>
            return ReplayTriggerGroup(
                id = id,
                matchAll = o["match"] == "all",
                screenPatterns = strings(o["url_patterns"]),
                events = strings(o["events"]),
                eventFilters = filters,
                flagKey = flag?.get("key") as? String,
                flagVariant = flag?.get("variant") as? String,
                sampleRate = (o["sample_rate"] as? Number)?.toDouble() ?: 1.0,
                minDurationMs = (o["min_duration_ms"] as? Number)?.toLong() ?: 0,
            )
        }
    }
}

/** 32-bit FNV-1a of the UTF-8 bytes (testdata/replay/sampling.json): the same session and key always land on the same side. */
object ReplaySampling {
    fun fnv1a32(s: String): Long {
        var h = 0x811c9dc5L
        for (b in s.toByteArray(Charsets.UTF_8)) h = ((h xor (b.toLong() and 0xff)) * 0x01000193L) and 0xffffffffL
        return h
    }

    fun sampled(sessionId: String, key: String, rate: Double) = fnv1a32("$sessionId:$key") / 4294967296.0 < rate
}

/**
 * Per-session trigger state: conditions latch once seen; [decide] returns the first group whose conditions hold and that
 * is sampled in, and keeps it for the session. Groups are OR-ed, a group's conditions combine by `match`, a group without
 * conditions always holds. A new session id starts every condition over (the current screen counts again). Thread-safe.
 */
class ReplayTriggers(val groups: List<ReplayTriggerGroup>) {
    private class State(var screen: Boolean = false, var event: Boolean = false, var flag: Boolean = false)
    private val regexes = groups.map { g -> g.screenPatterns.mapNotNull { runCatching { Regex(it) }.getOrNull() } }
    private var states = groups.map { State() }
    private var session: String? = null
    private var lastScreen: String? = null

    @Volatile var fired: ReplayTriggerGroup? = null
        private set

    val isEmpty get() = groups.isEmpty()

    @Synchronized fun screen(name: String) {
        lastScreen = name
        groups.indices.filter { i -> regexes[i].any { it.containsMatchIn(name) } }.forEach { states[it].screen = true }
    }

    @Synchronized fun event(name: String, props: Obj) {
        groups.forEachIndexed { i, g -> if (g.eventHit(name, props)) states[i].event = true }
    }

    /** [values]: the current value of each group's flag, read by the caller (a flag read may capture an exposure). */
    @Synchronized fun flags(values: Map<String, Any?>) {
        groups.forEachIndexed { i, g -> if (g.flagKey != null && g.flagHit(values[g.flagKey])) states[i].flag = true }
    }

    private fun satisfied(i: Int): Boolean {
        val g = groups[i]
        val s = states[i]
        val conds = buildList {
            if (regexes[i].isNotEmpty()) add(s.screen)
            if (g.hasEvents) add(s.event)
            if (g.flagKey != null) add(s.flag)
        }
        if (conds.isEmpty()) return true
        return if (g.matchAll) conds.all { it } else conds.any { it }
    }

    @Synchronized fun decide(sessionId: String): ReplayTriggerGroup? {
        if (session != sessionId) {
            if (session != null) {
                states = groups.map { State() }
                fired = null
                lastScreen?.let { name -> groups.indices.filter { i -> regexes[i].any { it.containsMatchIn(name) } }.forEach { states[it].screen = true } }
            }
            session = sessionId
        }
        if (fired == null) fired = groups.indices.firstOrNull { satisfied(it) && ReplaySampling.sampled(sessionId, groups[it].id, groups[it].sampleRate) }?.let { groups[it] }
        return fired
    }
}
