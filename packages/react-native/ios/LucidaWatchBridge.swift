import Foundation
#if os(iOS)
import WatchConnectivity
#if canImport(Lucida)
import Lucida
#endif

/// React Native module `NativeModules.LucidaWatch`. Contract: NativeWatchModule in src/watch.ts.
/// Takes the `WCSession` delegate on the first call from JS, not before: apps that never pass the module keep their own.
/// Compiled by the lucida-js mirror's rn-native workflow (needs the React Native toolchain); `WatchFileQueue` is covered by sdks/ios.
@objc(LucidaWatch)
final class LucidaWatchBridge: NSObject, WCSessionDelegate {
    @objc static func requiresMainQueueSetup() -> Bool { false }

    private static let queue = WatchFileQueue(
        url: FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0].appendingPathComponent("lucida/watch-events"))
    private let lock = NSLock()
    private var context: [String: Any]?

    /// Resolves the queued events, waiting until there is one; nil when a newer call took over.
    @objc(nextWatchEvents:rejecter:)
    func nextWatchEvents(_ resolve: @escaping (Any?) -> Void, rejecter reject: @escaping (String?, String?, Error?) -> Void) {
        activate()
        Self.queue.next { resolve($0) }
    }

    @objc(ackWatchEvents:)
    func ackWatchEvents(_ events: [String]) { Self.queue.ack(events) }

    @objc(pushWatchContext:distinctId:)
    func pushWatchContext(_ analytics: Bool, distinctId: String?) {
        let next = WatchRelay.context(analytics: analytics, distinctId: distinctId ?? "")
        lock.lock(); context = next; lock.unlock()
        activate()
        push()
    }

    private func activate() {
        guard WCSession.isSupported() else { return }
        let s = WCSession.default
        if s.delegate === self { return }
        s.delegate = self
        s.activate()
    }

    private func push() {
        lock.lock(); let next = context; lock.unlock()
        let s = WCSession.default
        guard let next, WCSession.isSupported(), s.activationState == .activated else { return }
        // Merge: the application context is one dictionary shared with the host app.
        try? s.updateApplicationContext(s.applicationContext.merging(next) { _, new in new })
    }

    func session(_ session: WCSession, activationDidCompleteWith state: WCSessionActivationState, error: Error?) { push() }
    func sessionWatchStateDidChange(_ session: WCSession) { push() }
    func session(_ session: WCSession, didReceiveUserInfo userInfo: [String: Any]) {
        if let json = userInfo[WatchRelay.eventKey] as? String { Self.queue.add(json) }
    }
    func sessionDidBecomeInactive(_ session: WCSession) {}
    func sessionDidDeactivate(_ session: WCSession) { session.activate() }  // user switched watches
}
#endif
