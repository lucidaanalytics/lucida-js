package com.lucida.core

/**
 * Feature flags: local evaluation over optional bootstrap definitions, server evaluation (POST /v1/flags)
 * for flags that need it (cohorts) or when no definitions are present. The last response is cached in
 * (gated) storage so cold starts have values offline. [reload] blocks; call it off the main thread.
 */
class Flags(
    private val core: Core,
    private var defs: List<Obj> = emptyList(),
    private val deviceProperties: Obj = emptyMap(),
    private val appVersion: String? = null,
    private val options: FlagOptions = FlagOptions(),
) {
    private val personProps = LinkedHashMap<String, Any?>()
    private val groupProps = LinkedHashMap<String, Map<String, Any?>>()
    private val listeners = java.util.concurrent.CopyOnWriteArrayList<(Obj) -> Unit>()
    private val statusListeners = java.util.concurrent.CopyOnWriteArrayList<(FlagsStatus) -> Unit>()
    private val meta = HashMap<String, Triple<String, Int, Boolean>>() // reason, condition index, evaluated locally
    private var loaded = false

    private var values = LinkedHashMap<String, Any?>()
    private var payloads = LinkedHashMap<String, Any?>()
    private var local = emptyMap<String, Any?>()
    private val called = HashSet<String>()
    var requestId: String? = null
        private set
    private var seq = 0

    init {
        core.storage.get(CACHE)?.let { raw ->
            runCatching {
                val j = Json.decodeObj(raw)
                values = LinkedHashMap(asObj(j["values"]) ?: error("cached flags have no values"))
                payloads = LinkedHashMap(asObj(j["payloads"]) ?: error("cached flags have no payloads"))
            }
        }
    }

    init {
        if (options.sendFeatureFlags) core.enricher = { event -> if (event == "\$snapshot") null else flagEventProps(synchronized(this) { LinkedHashMap(values) }) }
        // Bootstrap wins over the cache until the first reload replaces it.
        core.cfg.bootstrap?.let {
            values.putAll(it.flags)
            payloads.putAll(it.payloads)
        }
    }

    /** Called after every successful reload with all flag values. */
    fun onFeatureFlags(fn: (Obj) -> Unit) = listeners.add(fn)

    /** CHANGED after each successful reload, STALE when a reload fails after a success, ERROR when none has succeeded yet. */
    fun onFlagsStatus(fn: (FlagsStatus) -> Unit) = statusListeners.add(fn)

    private fun fail() {
        val s = if (synchronized(this) { loaded }) FlagsStatus.STALE else FlagsStatus.ERROR
        statusListeners.forEach { it(s) }
    }

    private fun publish() {
        synchronized(this) { loaded = true }
        val snapshot = all()
        listeners.forEach { it(snapshot) }
        statusListeners.forEach { it(FlagsStatus.CHANGED) }
    }

    /** Person properties used for flag evaluation only (no `$set` event, so no ingestion race). */
    fun setPersonPropertiesForFlags(props: Obj, reload: Boolean = true) {
        synchronized(this) { personProps.putAll(props) }
        if (reload) reload()
    }

    fun resetPersonPropertiesForFlags(reload: Boolean = true) {
        synchronized(this) { personProps.clear() }
        if (reload) reload()
    }

    fun setGroupPropertiesForFlags(type: String, props: Map<String, Any?>, reload: Boolean = true) {
        synchronized(this) { groupProps[type] = (groupProps[type] ?: emptyMap()) + props }
        if (reload) reload()
    }

    fun resetGroupPropertiesForFlags(reload: Boolean = true) {
        synchronized(this) { groupProps.clear() }
        if (reload) reload()
    }

    @Synchronized fun setDefinitions(d: List<Obj>) {
        defs = d
    }

    private fun context(deviceId: String?): Obj = buildMap {
        put("distinct_id", core.distinctId)
        put("groups", core.groups ?: emptyMap<String, String>())
        put("person_properties", LinkedHashMap(personProps))
        if (groupProps.isNotEmpty()) put("group_properties", LinkedHashMap(groupProps))
        put("device_properties", deviceProperties)
        appVersion?.let { put("app_version", it) }
        deviceId?.let { put("device_id", it) }
    }

    /** Local pass; true when the server must decide (or there are no definitions). */
    @Synchronized private fun evalLocal(deviceId: String?): Boolean {
        if (defs.isEmpty()) return true
        var server = false
        val v = LinkedHashMap<String, Any?>()
        val p = LinkedHashMap<String, Any?>()
        evaluateAll(defs, context(deviceId)).forEach { (k, r) ->
            if (requiresServer(r)) server = true
            else {
                v[k] = r["value"]
                r["payload"]?.let { p[k] = it }
                meta[k] = Triple(r["reason"] as? String ?: "", (r["condition_index"] as? Number)?.toInt() ?: -1, true)
            }
        }
        local = v
        values.putAll(v)
        payloads.putAll(p)
        return server
    }

    fun reload() {
        val mine = synchronized(this) { ++seq }
        // read outside the Flags lock: Core.deviceId locks Core, and capture holds Core while the enricher locks Flags
        val deviceId = if (core.consent.has("analytics")) core.deviceId else null
        if (!evalLocal(deviceId)) {
            publish()
            return
        }
        if (!core.consent.has("analytics")) return
        val body = Json.encode(
            buildMap {
                put("api_key", core.cfg.apiKey)
                put("distinct_id", core.distinctId)
                core.anonDistinctId?.let { put("anon_distinct_id", it) }
                put("device_id", core.deviceId)
                put("groups", core.groups ?: emptyMap<String, String>())
                put("person_properties", synchronized(this@Flags) { LinkedHashMap(personProps) })
                synchronized(this@Flags) { if (groupProps.isNotEmpty()) put("group_properties", LinkedHashMap(groupProps)) }
                if (options.evaluationContexts.isNotEmpty()) put("evaluation_contexts", options.evaluationContexts)
            },
        )
        val headers = mapOf("Content-Type" to "application/json", "User-Agent" to "${core.cfg.libName}/${core.cfg.libVersion}")
        val r = core.cfg.http.send("POST", "${core.host}/v1/flags", body, headers)
        val j = (if (r.status in 200..299) runCatching { Json.decodeObj(r.body) }.getOrNull() else null)
        if (j == null) {
            fail()
            return
        }
        val v = LinkedHashMap<String, Any?>()
        val p = LinkedHashMap<String, Any?>()
        val m = HashMap<String, Triple<String, Int, Boolean>>()
        (j["flags"] as? Map<*, *>)?.forEach { (k, x) ->
            if (x is Map<*, *>) {
                v[k as String] = x["value"] ?: x["variant"] ?: (x["enabled"] == true)
                x["payload"]?.let { p[k] = it }
                m[k] = Triple(x["reason"] as? String ?: "", (x["condition_index"] as? Number)?.toInt() ?: -1, false)
            } else {
                v[k as String] = x
            }
        }
        synchronized(this) {
            if (mine != seq) return // a newer reload superseded this one
            requestId = j["request_id"] as? String
            values = LinkedHashMap(local + v)
            payloads = p
            meta.putAll(m)
            core.storage.set(CACHE, Json.encode(mapOf("values" to values, "payloads" to payloads)))
        }
        publish()
    }

    /**
     * Value, payload, variant, raw Lucida reason and request id. A key with no value is served from
     * `FlagOptions.fallbacks` with reason `fallback` (no event); null when it has no fallback either.
     */
    fun getFeatureFlagDetails(key: String): FlagDetails? {
        val known = synchronized(this) { values.containsKey(key) }
        if (!known) return options.fallbacks[key]?.let { FlagDetails(it, null, null, "fallback", -1, null, false) }
        val v = get(key)
        val (m, rid, pl) = synchronized(this) { Triple(meta[key], requestId, payloads[key]) }
        return FlagDetails(v, pl, v as? String, m?.first ?: "", m?.second ?: -1, rid, m?.third ?: false)
    }

    /** false | true | variant key. Emits `$feature_flag_called` once per key/value; fallbacks emit nothing. */
    fun get(key: String): Any? {
        // a configured fallback is served silently; a missing flag without one still reports `false`
        val v = synchronized(this) { if (values.containsKey(key)) values[key] ?: false else null }
            ?: options.fallbacks[key]?.let { return it } ?: false
        if (options.sendFeatureFlagEvent && synchronized(called) { called.add("$key=$v") }) {
            core.capture("\$feature_flag_called", mapOf("\$feature_flag" to key, "\$feature_flag_response" to v))
        }
        return v
    }

    fun isEnabled(key: String) = get(key) != false
    fun payload(key: String): Any? = synchronized(this) { payloads[key] }
    fun all(): Obj = synchronized(this) { LinkedHashMap(values) }

    private companion object {
        const val CACHE = "lc_flags"
    }
}
