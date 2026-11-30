package com.lucida.core

/** A decoded JSON value as an object, or null when it is not a map with string keys. Checked copy, no unchecked cast. */
internal fun asObj(v: Any?): Obj? {
    val m = v as? Map<*, *> ?: return null
    val out = LinkedHashMap<String, Any?>(m.size)
    for ((k, x) in m) out[k as? String ?: return null] = x
    return out
}

/** A decoded JSON value as a list of objects (non-object items dropped), or null when it is not a list. */
internal fun asObjList(v: Any?): List<Obj>? = (v as? List<*>)?.mapNotNull(::asObj)
