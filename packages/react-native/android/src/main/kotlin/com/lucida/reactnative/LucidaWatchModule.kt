package com.lucida.reactnative

import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import com.facebook.react.bridge.ReadableArray

/** React Native module `NativeModules.LucidaWatch`. Contract: NativeWatchModule in src/watch.ts. */
class LucidaWatchModule(ctx: ReactApplicationContext) : ReactContextBaseJavaModule(ctx) {
    override fun getName() = "LucidaWatch"

    /** Resolves the queued events, waiting until there is one; null when a newer call took over. */
    @ReactMethod
    fun nextWatchEvents(promise: Promise) {
        // Throwable: NoClassDefFoundError when the app did not add play-services-wearable.
        try { WatchDataLayer.sweep(reactApplicationContext) } catch (_: Throwable) {}
        WatchQueue.of(reactApplicationContext).next { events ->
            promise.resolve(events?.let { list -> Arguments.createArray().apply { list.forEach { pushString(it) } } })
        }
    }

    @ReactMethod
    fun ackWatchEvents(events: ReadableArray) {
        WatchQueue.of(reactApplicationContext).ack(events.toArrayList().filterIsInstance<String>())
    }

    @ReactMethod
    fun pushWatchContext(analytics: Boolean, distinctId: String?) {
        try { WatchDataLayer.push(reactApplicationContext, analytics, distinctId) } catch (_: Throwable) {}
    }
}
