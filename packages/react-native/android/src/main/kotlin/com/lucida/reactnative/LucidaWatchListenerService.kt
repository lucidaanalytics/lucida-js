package com.lucida.reactnative

import com.google.android.gms.wearable.DataEvent
import com.google.android.gms.wearable.DataEventBuffer
import com.google.android.gms.wearable.WearableListenerService

/**
 * Receives events from the Wear OS app (lucida-wear) also while JavaScript is not running. Not in the library manifest:
 * the app declares it, together with play-services-wearable (the Expo plugin's `wearOs` option does both).
 */
class LucidaWatchListenerService : WearableListenerService() {
    override fun onDataChanged(events: DataEventBuffer) {
        for (e in events) {
            if (e.type == DataEvent.TYPE_CHANGED && e.dataItem.uri.path?.startsWith(WatchDataLayer.EVENT_PATH) == true) {
                WatchDataLayer.store(this, e.dataItem)
            }
        }
    }
}
