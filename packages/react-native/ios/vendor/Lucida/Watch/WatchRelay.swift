import Foundation

/// The watch <-> phone contract, shared by `LucidaWatch` and `LucidaWatchReceiver`.
/// Watch to phone: `[eventKey: <wire event v1 JSON>]`. Phone to watch: `[contextKey: ["analytics": Bool, "distinct_id": String]]`.
public enum WatchRelay {
    public static let eventKey = "lucida_event"
    public static let contextKey = "lucida"

    /// The id is only sent while analytics consent is granted.
    public static func context(analytics: Bool, distinctId: String) -> [String: Any] {
        var c: [String: Any] = ["analytics": analytics]
        if analytics { c["distinct_id"] = distinctId }
        return [contextKey: c]
    }

    public static func message(_ event: WireEvent) -> [String: Any]? {
        guard let d = try? JSONEncoder().encode(event) else { return nil }
        return [eventKey: String(decoding: d, as: UTF8.self)]
    }

    /// nil for anything that is not a complete relayed event.
    public static func event(from message: [String: Any]) -> WireEvent? {
        guard let json = message[eventKey] as? String, let e = try? JSONDecoder().decode(WireEvent.self, from: Data(json.utf8)),
              !e.uuid.isEmpty, !e.event.isEmpty, !e.distinctId.isEmpty else { return nil }
        return e
    }

    /// A new watch event. `store` keeps the watch's own session id (30 min idle, 24 h total).
    public static func makeEvent(_ name: String, properties: Props, distinctId: String, store: KeyValueStore, clock: LucidaClock) -> WireEvent {
        let now = clock.now()
        var p = properties
        p["$session_id"] = .string(SessionManager(store: store, clock: clock).touch().sessionId)
        p["$lib"] = "lucida-watchos"
        p["$lib_version"] = .string(libVersion)
        p["$device_type"] = "Wearable"
        return WireEvent(uuid: UUIDv7.make(nowMs: UInt64(now.timeIntervalSince1970 * 1000)), event: name, distinctId: distinctId,
                         timestamp: ISO8601.string(now), properties: p)
    }

    public static func forgetSession(store: KeyValueStore, clock: LucidaClock) {
        SessionManager(store: store, clock: clock).reset()
    }
}
