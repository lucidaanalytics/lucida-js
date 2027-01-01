import Foundation
#if canImport(WatchConnectivity) && (os(iOS) || os(watchOS))
import WatchConnectivity
#endif

/// Phone side of the watch relay: forwards relayed events into `client` and tells the watch the consent decision and
/// distinct_id, again after every change. Keep a strong reference for the life of the app.
public final class LucidaWatchReceiver: NSObject {
    private let client: LucidaClient
    private let send: (([String: Any]) -> Void)?

    /// `send` replaces the WatchConnectivity push (tests, or an app that owns `WCSession` and merges contexts itself).
    public init(client: LucidaClient, send: (([String: Any]) -> Void)? = nil) {
        self.client = client
        self.send = send
        super.init()
        client.onStateChange { [weak self] in self?.push() }
    }

    /// True when `userInfo` was a Lucida watch event (even if consent made the client drop it).
    /// Call from your own `session(_:didReceiveUserInfo:)` if you already have a `WCSessionDelegate`.
    @discardableResult
    public func handle(userInfo: [String: Any]) -> Bool {
        guard userInfo[WatchRelay.eventKey] != nil else { return false }
        if let e = WatchRelay.event(from: userInfo) { client.relay(e) }
        return true
    }

    public var context: [String: Any] {
        WatchRelay.context(analytics: client.consent.analytics, distinctId: client.distinctId)
    }

    /// Send the current decision and id. Runs by itself after consent, `identify` and `reset`.
    public func push() {
        if let send { return send(context) }
        #if canImport(WatchConnectivity) && os(iOS)
        let s = WCSession.default
        guard WCSession.isSupported(), s.activationState == .activated else { return }
        // Merge: the application context is one dictionary shared with the host app.
        try? s.updateApplicationContext(s.applicationContext.merging(context) { _, new in new })
        #endif
    }
}

#if canImport(WatchConnectivity) && os(iOS)
extension LucidaWatchReceiver: WCSessionDelegate {
    /// Take the `WCSession` delegate. Apps with their own delegate skip this and call `handle(userInfo:)` and `push()`.
    public func activate() {
        guard WCSession.isSupported() else { return }
        WCSession.default.delegate = self
        WCSession.default.activate()
    }

    public func session(_ session: WCSession, activationDidCompleteWith state: WCSessionActivationState, error: Error?) { push() }
    public func sessionWatchStateDidChange(_ session: WCSession) { push() }
    public func session(_ session: WCSession, didReceiveUserInfo userInfo: [String: Any]) { handle(userInfo: userInfo) }
    public func sessionDidBecomeInactive(_ session: WCSession) {}
    public func sessionDidDeactivate(_ session: WCSession) { session.activate() }  // user switched watches
}
#endif
