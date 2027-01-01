import Foundation

/// Decides which relayed watch events the phone may still forward: none timed while analytics consent was revoked
/// (the watch may not have heard of it yet), none under an id that `reset()` retired.
final class RelayGate {
    private struct State: Codable {
        /// `[from]` or `[from, to]` in epoch seconds.
        var off: [[Double]] = []
        var retired: [String] = []
    }
    private static let key = "lc_watch_gate"
    private static let cap = 50
    private let store: KeyValueStore
    private let clock: LucidaClock
    private var s: State

    /// `store` is the ungated one: a revocation is a consent record, like `lc_consent`.
    init(store: KeyValueStore, clock: LucidaClock) {
        self.store = store
        self.clock = clock
        s = store.get(Self.key).flatMap { try? JSONDecoder().decode(State.self, from: Data($0.utf8)) } ?? State()
    }

    private var now: Double { clock.now().timeIntervalSince1970 }

    /// Call only when the analytics decision actually changed.
    func consentChanged(granted: Bool) {
        if !granted {
            s.off.append([now])
            // Merging the two oldest only ever drops more.
            if s.off.count > Self.cap {
                let merged = [s.off[0][0], s.off[1].last!]
                s.off.replaceSubrange(0...1, with: [merged])
            }
        } else if let last = s.off.last, last.count == 1 {
            s.off[s.off.count - 1].append(now)
        } else { return }
        save()
    }

    /// `reset()`: these ids belong to the user who left. Nothing is stored before a first consent.
    func retire(_ ids: [String], granted: Bool) {
        s.retired = Array((s.retired.filter { !ids.contains($0) } + Set(ids).sorted()).suffix(Self.cap))
        if granted || store.get(Self.key) != nil { save() }
    }

    func allows(_ event: WireEvent, distinctId: String) -> Bool {
        if event.distinctId != distinctId && s.retired.contains(event.distinctId) { return false }
        if s.off.isEmpty { return true }
        guard let t = ISO8601.date(event.timestamp)?.timeIntervalSince1970 else { return false }
        return !s.off.contains { t >= $0[0] && ($0.count == 1 || t < $0[1]) }
    }

    private func save() {
        if let d = try? JSONEncoder().encode(s) { store.set(Self.key, String(decoding: d, as: UTF8.self)) }
    }
}
