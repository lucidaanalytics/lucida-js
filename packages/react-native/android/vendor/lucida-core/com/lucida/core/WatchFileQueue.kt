package com.lucida.core

import java.io.File

/**
 * Relayed watch events kept on disk (one JSON per line, newest [cap]) until a reader acks them; used by hosts whose
 * reader starts late (React Native). One pending reader at a time.
 */
class WatchFileQueue(private val file: File, private val cap: Int = 200) {
    private var waiter: ((List<String>?) -> Unit)? = null

    /** Throws when the event could not be stored, so the caller keeps its copy. */
    @Synchronized fun add(json: String) {
        // Raw newlines are only whitespace in JSON.
        val lines = (read() + json.replace('\n', ' ')).takeLast(cap)
        write(lines)
        deliver()
    }

    /** Delete events the reader has stored. Matched by content: the cap may have dropped some since [next]. */
    @Synchronized fun ack(events: Collection<String>) {
        val done = events.toHashSet()
        write(read().filterNot { it in done })
    }

    private fun write(lines: List<String>) {
        val tmp = File(file.path + ".tmp")
        tmp.writeText(lines.joinToString("\n"))
        // Windows (the JVM tests) does not rename over an existing file.
        if (!tmp.renameTo(file) && !(file.delete() && tmp.renameTo(file))) throw java.io.IOException("cannot replace ${file.path}")
    }

    /**
     * Calls [reader] once with everything queued, now or when the first event arrives; a reader it replaces gets null.
     * They stay queued until [ack].
     */
    @Synchronized fun next(reader: (List<String>?) -> Unit) {
        waiter?.invoke(null)
        waiter = reader
        deliver()
    }

    private fun read(): List<String> = if (file.exists()) file.readLines().filter { it.isNotBlank() } else emptyList()

    private fun deliver() {
        val w = waiter ?: return
        val lines = read()
        if (lines.isEmpty()) return
        waiter = null
        w(lines)
    }
}
