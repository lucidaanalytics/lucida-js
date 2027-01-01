package com.lucida.reactnative

import android.content.Context
import android.net.Uri
import com.google.android.gms.wearable.DataClient
import com.google.android.gms.wearable.DataItem
import com.google.android.gms.wearable.DataMapItem
import com.google.android.gms.wearable.PutDataMapRequest
import com.google.android.gms.wearable.Wearable
import com.lucida.core.WatchFileQueue
import java.io.File

/**
 * Every use of play-services-wearable (compileOnly) is here or in [LucidaWatchListenerService], so the module loads in
 * apps without it. Paths and keys are lucida-wear's.
 */
internal object WatchDataLayer {
    const val EVENT_PATH = "/lucida/event/"
    private const val CONSENT_PATH = "/lucida/consent"

    /** Move one relayed event into the queue. The item stays when it cannot be stored. */
    fun store(context: Context, item: DataItem) {
        val json = DataMapItem.fromDataItem(item).dataMap.getString("json")
        if (json != null && runCatching { WatchQueue.of(context).add(json) }.isFailure) return
        Wearable.getDataClient(context).deleteDataItems(item.uri)
    }

    /** Events synced before the listener service existed. */
    fun sweep(context: Context) {
        Wearable.getDataClient(context)
            .getDataItems(Uri.Builder().scheme("wear").path(EVENT_PATH).build(), DataClient.FILTER_PREFIX)
            .addOnSuccessListener { buffer ->
                try {
                    buffer.forEach { store(context, it) }
                } finally {
                    buffer.release()
                }
            }
    }

    fun push(context: Context, analytics: Boolean, distinctId: String?) {
        val request = PutDataMapRequest.create(CONSENT_PATH).apply {
            dataMap.putBoolean("analytics", analytics)
            if (analytics && distinctId != null) dataMap.putString("distinct_id", distinctId)
        }.asPutDataRequest().setUrgent()
        Wearable.getDataClient(context).putDataItem(request)
    }
}

/** One queue per process, shared by the listener service and the JS module. */
internal object WatchQueue {
    private var queue: WatchFileQueue? = null

    @Synchronized fun of(context: Context): WatchFileQueue =
        queue ?: WatchFileQueue(File(context.applicationContext.filesDir, "lucida_watch_queue")).also { queue = it }
}
