package com.lucida.android

import android.util.Log

/**
 * Drop-in for `android.util.Log` that also mirrors the line into session replay as a console entry (needs
 * `ReplayConfig(captureLogs = true)`; text is withheld unless `maskLogs = false`). Logcat still gets every line.
 */
object LucidaLog {
    fun v(tag: String, msg: String, tr: Throwable? = null): Int = emit(Log.VERBOSE, "log", tag, msg, tr)
    fun d(tag: String, msg: String, tr: Throwable? = null): Int = emit(Log.DEBUG, "log", tag, msg, tr)
    fun i(tag: String, msg: String, tr: Throwable? = null): Int = emit(Log.INFO, "info", tag, msg, tr)
    fun w(tag: String, msg: String, tr: Throwable? = null): Int = emit(Log.WARN, "warn", tag, msg, tr)
    fun e(tag: String, msg: String, tr: Throwable? = null): Int = emit(Log.ERROR, "error", tag, msg, tr)

    private fun emit(priority: Int, level: String, tag: String, msg: String, tr: Throwable?): Int {
        LucidaAndroid.clientOrNull?.replay?.log(level, "$tag: $msg")  // stack traces stay in logcat (error tracking is Watchtower's)
        return Log.println(priority, tag, if (tr == null) msg else "$msg\n${Log.getStackTraceString(tr)}")
    }
}
